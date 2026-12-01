// Property-based tests for Timeline scheduling, total duration, and rejection
// of negative durations (tasks 10.2, 10.3, 10.4).
//
// These validate three correctness properties from design.md "Correctness
// Properties", placed next to the Timeline implementation so regressions
// surface early:
//   - Property 14: Timeline scheduling places entries and advances the cursor
//                  (Req 8.1, 8.3, 8.4)
//   - Property 15: Total duration is the latest end time          (Req 8.5)
//   - Property 18: Negative durations are rejected and inert      (Req 8.8)
// Each property runs at least 100 fast-check iterations (200 here) to match the
// other engine property tests.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { AnimationSpec } from "@animation/index";
import { isErr, isOk } from "@core/index";
import { Timeline } from "./timeline";

const NUM_RUNS = 200;

/**
 * A simple, self-contained `fadeIn` animation spec used as the played
 * animation. Timeline scheduling is independent of the spec's contents, so a
 * single trivially-valid spec keeps the generators focused on durations.
 */
const fadeIn = (targetId = "a"): AnimationSpec => ({
  kind: "fadeIn",
  targetId,
  easing: "linear",
});

/**
 * A non-negative, finite duration in seconds. Both bounds of interest are
 * exercised: 0 (a degenerate but valid duration) is mixed in explicitly
 * alongside arbitrary positive values.
 */
const nonNegativeDuration = fc.oneof(
  fc.double({ min: 0, max: 1_000_000, noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(0, 0.5, 1, 1_000_000),
);

/**
 * A strictly-negative, finite duration in seconds. `-0` is intentionally
 * excluded because `-0 < 0` is false in JavaScript, so it is a valid (zero)
 * duration rather than a rejected one. Explicit constants cover notable edges.
 */
const negativeDuration = fc.oneof(
  fc.double({ min: -1_000_000, max: -1e-9, noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(-1e-9, -0.5, -1, -1000, -1_000_000),
);

/**
 * A single authoring operation against the Timeline: either play an animation
 * for `duration` seconds, or wait `duration` seconds. Used to drive arbitrary
 * play/wait sequences from a fresh Timeline.
 */
const operationArb = fc.array(
  fc.oneof(
    fc.record({ kind: fc.constant("play" as const), duration: nonNegativeDuration }),
    fc.record({ kind: fc.constant("wait" as const), duration: nonNegativeDuration }),
  ),
  { minLength: 0, maxLength: 40 },
);

describe("Property 14: Timeline scheduling places entries and advances the cursor", () => {
  // Feature: vivace-core, Property 14: *For any* sequence of `play` and `wait` operations with non-negative durations starting from a fresh Timeline, each `play` adds exactly one entry whose start time equals the cursor position immediately before it and then advances the cursor by the animation duration; each `wait` advances the cursor by its duration and adds no entry; and every entry's start time is greater than or equal to 0.
  // Validates: Requirements 8.1, 8.3, 8.4
  it("appends one entry per play at startTime=cursor, advances cursor on play/wait, and adds no entry on wait", () => {
    fc.assert(
      fc.property(operationArb, (operations) => {
        const timeline = new Timeline();

        // Model the expected schedule by replaying the same operations with the
        // same sequential additions, so cursor arithmetic matches bit-for-bit.
        let modelCursor = 0;
        const expectedEntries: { startTime: number; duration: number }[] = [];

        for (let i = 0; i < operations.length; i += 1) {
          const op = operations[i];
          const cursorBefore = timeline.cursor;
          const entriesBefore = timeline.entries.length;

          const result = op.kind === "play" ? timeline.play(fadeIn(), op.duration) : timeline.wait(op.duration);

          // Non-negative durations are always accepted.
          expect(isOk(result)).toBe(true);

          if (op.kind === "play") {
            // Exactly one entry is appended, anchored at the cursor before the call.
            expect(timeline.entries.length).toBe(entriesBefore + 1);
            const appended = timeline.entries[timeline.entries.length - 1];
            expect(appended.startTime).toBe(cursorBefore);
            expect(appended.duration).toBe(op.duration);
            expectedEntries.push({ startTime: modelCursor, duration: op.duration });
          } else {
            // A wait adds no entry.
            expect(timeline.entries.length).toBe(entriesBefore);
          }

          // Both play and wait advance the cursor by the duration.
          modelCursor += op.duration;
          expect(timeline.cursor).toBe(modelCursor);
        }

        // The full entry list matches the model (order, startTimes, durations),
        // and every entry's start time is >= 0 (Requirement 8.1).
        expect(timeline.entries.length).toBe(expectedEntries.length);
        for (let i = 0; i < expectedEntries.length; i += 1) {
          expect(timeline.entries[i].startTime).toBe(expectedEntries[i].startTime);
          expect(timeline.entries[i].duration).toBe(expectedEntries[i].duration);
          expect(timeline.entries[i].startTime).toBeGreaterThanOrEqual(0);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 15: Total duration is the latest end time", () => {
  // Feature: vivace-core, Property 15: *For any* Timeline, the total Scene duration equals the maximum of `startTime + duration` over all entries, or 0 when the Timeline has no entries.
  // Validates: Requirements 8.5
  it("equals max(startTime + duration) over all entries, or 0 when empty", () => {
    fc.assert(
      fc.property(operationArb, (operations) => {
        const timeline = new Timeline();
        for (const op of operations) {
          if (op.kind === "play") {
            timeline.play(fadeIn(), op.duration);
          } else {
            timeline.wait(op.duration);
          }
        }

        // Independently compute the latest end time from the resulting entries.
        const expected =
          timeline.entries.length === 0
            ? 0
            : Math.max(...timeline.entries.map((e) => e.startTime + e.duration));

        expect(timeline.totalDuration()).toBe(expected);

        // An empty timeline (no entries scheduled) reports exactly 0.
        if (timeline.entries.length === 0) {
          expect(timeline.totalDuration()).toBe(0);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 18: Negative durations are rejected and inert", () => {
  // Feature: vivace-core, Property 18: *For any* negative wait duration or animation duration, the schedule operation is rejected, no entry is added to the Timeline, the current Timeline position is unchanged, and a localized invalid-duration error is returned.
  // Validates: Requirements 8.8
  it("rejects a negative play/wait with a localized error and leaves entries and cursor unchanged", () => {
    fc.assert(
      fc.property(
        operationArb,
        fc.constantFrom("play" as const, "wait" as const),
        negativeDuration,
        (priorOps, kind, badDuration) => {
          const timeline = new Timeline();

          // Establish an arbitrary prior state with valid operations.
          for (const op of priorOps) {
            if (op.kind === "play") {
              timeline.play(fadeIn(), op.duration);
            } else {
              timeline.wait(op.duration);
            }
          }

          // Snapshot the schedule and cursor before the rejected operation.
          const entriesBefore = timeline.entries.map((e) => ({ ...e }));
          const cursorBefore = timeline.cursor;

          const result = kind === "play" ? timeline.play(fadeIn(), badDuration) : timeline.wait(badDuration);

          // The operation is rejected with the localized invalid-duration error.
          expect(isErr(result)).toBe(true);
          if (isErr(result)) {
            expect(result.error.key).toBe("error.timeline.invalidDuration");
            expect(result.error.params?.duration).toBe(String(badDuration));
          }

          // No entry was added and the cursor is unchanged (inert).
          expect(timeline.entries).toEqual(entriesBefore);
          expect(timeline.cursor).toBe(cursorBefore);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
