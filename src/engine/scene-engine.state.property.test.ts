// Property-based tests for the Scene Engine's `stateAt` scene-state resolution
// (tasks 10.6, 10.7).
//
// These validate two correctness properties from design.md "Correctness
// Properties", kept separate from scene-engine.property.test.ts (which holds
// Properties 6-10) so the state-at surface has its own focused suite:
//   - Property 16: State-at classifies every animation by query time (Req 8.6)
//   - Property 17: Out-of-range state queries are rejected           (Req 8.7)
// Each property runs at least 100 fast-check iterations (200 here) to match the
// other engine property tests.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { AnimationSpec } from "@animation/index";
import { isErr, isOk } from "@core/index";
import { TextPrimitive } from "./primitive";
import { SceneEngine } from "./scene-engine";

const NUM_RUNS = 200;

/** Linear interpolation, identical to the animation evaluator's `lerp`. */
function lerp(start: number, target: number, t: number): number {
  return start + (target - start) * t;
}

/** One authoring step's data: an idle gap, then a move animation. */
interface PlayStep {
  wait: number;
  duration: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  base: { x: number; y: number };
}

/** Bounded, finite logical coordinates (negatives and zero included). */
const coord = fc.double({ min: -100, max: 100, noNaN: true, noDefaultInfinity: true });
const vec2Arb: fc.Arbitrary<{ x: number; y: number }> = fc.record({ x: coord, y: coord });

/**
 * One authoring step: a `wait` of `wait` seconds followed by a `move` animation
 * played for `duration` seconds on a freshly added primitive. The primitive is
 * authored at `base`; the move runs `from -> to`. Using a distinct primitive
 * per step keeps the three classifications (completed / interpolated /
 * unaffected) independently observable: at any in-range query time `t` an
 * earlier step is completed, the containing step is interpolated, and a later
 * step is unaffected.
 */
const playStepArb: fc.Arbitrary<PlayStep> = fc.record({
  // Non-negative idle gap before this step's animation (creates "unaffected"
  // windows ahead of the cursor).
  wait: fc.double({ min: 0, max: 20, noNaN: true, noDefaultInfinity: true }),
  // Strictly-positive duration so the interpolation window has width.
  duration: fc.double({ min: 0.05, max: 50, noNaN: true, noDefaultInfinity: true }),
  from: vec2Arb,
  to: vec2Arb,
  base: vec2Arb,
});

describe("Property 16: State-at classifies every animation by query time", () => {
  /** At least one scheduled animation so each query has entries to classify. */
  const sceneArb = fc.array(playStepArb, { minLength: 1, maxLength: 6 });

  /**
   * A normalized fraction of the total duration, used to land the query time
   * `t = frac * totalDuration` anywhere in `[0, totalDuration]`. The inclusive
   * boundaries (0 and totalDuration) and the midpoint are mixed in explicitly.
   */
  const fracArb = fc.oneof(
    fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
    fc.constantFrom(0, 0.5, 1),
  );

  // Feature: vivace-core, Property 16: *For any* Timeline and *any* query time `t` in `[0, totalDuration]`, every entry whose end time is at or before `t` is applied in its completed state, every entry whose start time is at or before `t` and whose end time is after `t` is applied in its interpolated state, and every entry whose start time is after `t` leaves its target unaffected.
  // Validates: Requirements 8.6
  it("reflects every timeline entry according to its window: completed (final), interpolated, or unaffected (base)", () => {
    fc.assert(
      fc.property(sceneArb, fracArb, (steps, frac) => {
        const engine = new SceneEngine();

        // Build the scene: one primitive + one move per step, scheduled in
        // order. Mirror the timeline cursor so each entry's startTime is known.
        type Entry = {
          label: string;
          startTime: number;
          duration: number;
          from: { x: number; y: number };
          to: { x: number; y: number };
          base: { x: number; y: number };
        };
        const entries: Entry[] = [];
        let cursor = 0;

        steps.forEach((step, i) => {
          const label = `prim-${i}`;
          const prim = new TextPrimitive({ text: label, position: { x: step.base.x, y: step.base.y } });
          engine.addPrimitive(null, prim);

          // wait advances the cursor without scheduling; play anchors at cursor.
          cursor += step.wait;
          expect(isOk(engine.wait(step.wait))).toBe(true);
          const startTime = cursor;
          const spec: AnimationSpec = {
            kind: "move",
            targetId: prim.id,
            from: { x: step.from.x, y: step.from.y },
            to: { x: step.to.x, y: step.to.y },
            easing: "linear",
          };
          expect(isOk(engine.play(spec, step.duration))).toBe(true);
          cursor += step.duration;

          entries.push({ label, startTime, duration: step.duration, from: step.from, to: step.to, base: step.base });
        });

        const totalDuration = engine.totalDuration();
        // frac in [0, 1] keeps t within the inclusive in-range interval.
        const t = frac * totalDuration;

        // An in-range query always succeeds (Property 16 / Req 8.6).
        const result = engine.stateAt(t);
        expect(isOk(result)).toBe(true);
        if (!isOk(result)) {
          return;
        }

        // Index the resolved text commands by their unique label. Each primitive
        // emits exactly one text command, so every entry is observable.
        const posByLabel = new Map<string, { x: number; y: number }>();
        for (const cmd of result.value) {
          if (cmd.kind === "text") {
            posByLabel.set(cmd.text, { x: cmd.pos.x, y: cmd.pos.y });
          }
        }
        expect(posByLabel.size).toBe(entries.length);

        for (const entry of entries) {
          const end = entry.startTime + entry.duration;
          const actual = posByLabel.get(entry.label);
          expect(actual).toBeDefined();
          if (actual === undefined) {
            return;
          }

          if (t < entry.startTime) {
            // Unaffected: the move has not started, so the primitive remains at
            // its authored base position (NOT the move's `from` value).
            expect(actual.x).toBeCloseTo(entry.base.x, 9);
            expect(actual.y).toBeCloseTo(entry.base.y, 9);
          } else if (t >= end) {
            // Completed: resolved to the move's final (target) value, alpha = 1.
            expect(actual.x).toBeCloseTo(lerp(entry.from.x, entry.to.x, 1), 9);
            expect(actual.y).toBeCloseTo(lerp(entry.from.y, entry.to.y, 1), 9);
          } else {
            // Interpolated: linear easing over normalized progress in the window.
            const alpha = (t - entry.startTime) / entry.duration;
            expect(actual.x).toBeCloseTo(lerp(entry.from.x, entry.to.x, alpha), 9);
            expect(actual.y).toBeCloseTo(lerp(entry.from.y, entry.to.y, alpha), 9);
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 17: Out-of-range state queries are rejected", () => {
  /**
   * A scene of zero or more scheduled moves. Allowing an empty scene exercises
   * the `totalDuration === 0` case, where every non-zero query time is
   * out of range.
   */
  const sceneArb = fc.array(playStepArb, { minLength: 0, maxLength: 6 });

  /** Strictly-negative query times, including just below the lower boundary. */
  const belowZero: fc.Arbitrary<number> = fc.oneof(
    fc.double({ min: -1e6, max: -1e-9, noNaN: true, noDefaultInfinity: true }),
    fc.constantFrom(-1e-9, -0.5, -1, -1000, -1e6, Number.NEGATIVE_INFINITY),
  );

  /** Positive offsets added past `totalDuration`, including just above it. */
  const aboveOffset: fc.Arbitrary<number> = fc.oneof(
    fc.double({ min: 1e-9, max: 1e6, noNaN: true, noDefaultInfinity: true }),
    fc.constantFrom(1e-9, 1e-6, 0.5, 1, 1000, 1e6, Number.POSITIVE_INFINITY),
  );

  /** Either a below-zero time or an above-duration offset, tagged by side. */
  const outOfRangeArb = fc.oneof(
    fc.record({ side: fc.constant("below" as const), value: belowZero }),
    fc.record({ side: fc.constant("above" as const), offset: aboveOffset }),
  );

  /** Build an engine from a list of authoring steps (wait + move per step). */
  function buildScene(steps: readonly PlayStep[]): SceneEngine {
    const engine = new SceneEngine();
    steps.forEach((step, i) => {
      const prim = new TextPrimitive({ text: `prim-${i}`, position: { x: step.base.x, y: step.base.y } });
      engine.addPrimitive(null, prim);
      engine.wait(step.wait);
      const spec: AnimationSpec = {
        kind: "move",
        targetId: prim.id,
        from: { x: step.from.x, y: step.from.y },
        to: { x: step.to.x, y: step.to.y },
        easing: "linear",
      };
      engine.play(spec, step.duration);
    });
    return engine;
  }

  // Feature: vivace-core, Property 17: *For any* query time less than 0 or greater than the total Scene duration, `stateAt` returns a localized error indicating the time is outside the Scene duration.
  // Validates: Requirements 8.7
  it("rejects t < 0 and t > totalDuration with a localized out-of-range error and produces no display list", () => {
    fc.assert(
      fc.property(sceneArb, outOfRangeArb, (steps, query) => {
        const engine = buildScene(steps);
        const totalDuration = engine.totalDuration();

        let t: number;
        if (query.side === "below") {
          t = query.value;
          // Sanity: the generated time is genuinely below the lower boundary.
          expect(t < 0).toBe(true);
        } else {
          t = Number.isFinite(query.offset) ? totalDuration + query.offset : query.offset;
          // Floating-point rounding can collapse a tiny offset back onto the
          // boundary; only assert the property where t is genuinely above it.
          fc.pre(t > totalDuration);
        }

        const result = engine.stateAt(t);

        // Rejected with the localized out-of-range error...
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error.key).toBe("error.timeline.queryOutOfRange");
          expect(result.error.params?.time).toBe(String(t));
          expect(result.error.params?.duration).toBe(String(totalDuration));
        }
        // ...and no display list is produced.
        expect(isOk(result)).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
