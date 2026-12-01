import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { frameCount } from "@encoding/frame-count";

// Property-based test for the pure frame-count math (Property 23 in design.md
// "Correctness Properties"). It runs at least 100 iterations and constrains the
// generators to sane, finite ranges so the float multiplication stays
// well-conditioned: duration in [0, 3600] seconds (up to an hour) and fps in
// [1, 240].

// A non-negative, finite Scene duration in seconds.
const duration = fc.double({ min: 0, max: 3600, noNaN: true, noDefaultInfinity: true });

// A positive, finite frame rate in frames per second.
const fps = fc.double({ min: 1, max: 240, noNaN: true, noDefaultInfinity: true });

describe("frameCount — property-based", () => {
  // Feature: vivace-core, Property 23: For any non-negative total Scene duration and any positive frames-per-second, the encoded frame count equals `round(duration · fps)`.
  // Validates: Requirements 11.3
  it("Property 23: exported frame count matches duration and frame rate", () => {
    fc.assert(
      fc.property(duration, fps, (dur, rate) => {
        const count = frameCount(dur, rate);

        // The count equals round(duration · fps).
        expect(count).toBe(Math.round(dur * rate));

        // It is a non-negative integer.
        expect(Number.isInteger(count)).toBe(true);
        expect(count).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: 200 }
    );
  });

  // Feature: vivace-core, Property 23: For any non-negative total Scene duration and any positive frames-per-second, the encoded frame count equals `round(duration · fps)`.
  // Validates: Requirements 11.3
  it("Property 23: whole-frame cases are exact", () => {
    fc.assert(
      fc.property(
        // A whole number of seconds and an integer fps yield an exact, integer
        // frame count with no rounding involved.
        fc.integer({ min: 0, max: 3600 }),
        fc.integer({ min: 1, max: 240 }),
        (wholeSeconds, intFps) => {
          expect(frameCount(wholeSeconds, intFps)).toBe(wholeSeconds * intFps);
        }
      ),
      { numRuns: 200 }
    );
  });
});
