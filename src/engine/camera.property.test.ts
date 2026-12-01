// Property-based test for the Camera zoom validation (task 12.2).
//
// Validates Property 22 from design.md "Correctness Properties": zoom is
// accepted iff it lies in the inclusive range [0.01, 100], and a rejected zoom
// returns a localized out-of-range error while preserving the previous zoom
// factor unchanged. Placed next to the Camera implementation so regressions
// surface early. Runs at least 100 fast-check iterations (200 here).

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { isOk, isErr } from "@core/index";
import { Camera } from "./camera";

const NUM_RUNS = 200;

// Inclusive zoom bounds accepted by the Camera (Requirement 10.5).
const MIN_ZOOM = 0.01;
const MAX_ZOOM = 100;

/**
 * An in-range zoom factor: any finite value within [0.01, 100] inclusive,
 * with the two bounds (and 1.0) explicitly included so the boundary cases are
 * always exercised.
 */
const inRangeZoom = fc.oneof(
  fc.double({ min: MIN_ZOOM, max: MAX_ZOOM, noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(MIN_ZOOM, MAX_ZOOM, 1.0),
);

/**
 * An out-of-range zoom factor: values strictly below 0.01 (including zero and
 * negatives), values strictly above 100, and NaN. Explicit constants cover the
 * notable edges (0, negatives, just-below-min, just-above-max, NaN).
 */
const outOfRangeZoom = fc.oneof(
  // Below the minimum: includes 0, negatives, and small positives < 0.01.
  fc.double({ min: -1_000_000, max: 0.009, noNaN: true, noDefaultInfinity: true }),
  // Above the maximum.
  fc.double({ min: 100.000001, max: 1_000_000_000, noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(0, -0, -1, -100, 0.0099999, 100.000001, 1_000_000, NaN),
);

describe("Camera zoom validation — property-based", () => {
  // Feature: vivace-core, Property 22: *For any* zoom value, `zoomTo` accepts it if and only if it lies in `[0.01, 100]` (both bounds inclusive, so 100.0 is accepted); when rejected, it returns a localized out-of-range error and preserves the previous zoom factor unchanged.
  // Validates: Requirements 10.5
  it("Property 22: accepts any factor within [0.01, 100] inclusive and applies it", () => {
    fc.assert(
      fc.property(inRangeZoom, (factor) => {
        const camera = new Camera();

        const result = camera.zoomTo(factor);

        // In-range factors are accepted and the zoom is updated exactly.
        expect(isOk(result)).toBe(true);
        expect(camera.snapshot().zoom).toBe(factor);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: vivace-core, Property 22: *For any* zoom value, `zoomTo` accepts it if and only if it lies in `[0.01, 100]` (both bounds inclusive, so 100.0 is accepted); when rejected, it returns a localized out-of-range error and preserves the previous zoom factor unchanged.
  // Validates: Requirements 10.5
  it("Property 22: rejects any factor outside [0.01, 100] and preserves the previous zoom", () => {
    fc.assert(
      fc.property(inRangeZoom, outOfRangeZoom, (priorZoom, badFactor) => {
        const camera = new Camera();

        // Establish a known prior zoom inside the valid range.
        expect(isOk(camera.zoomTo(priorZoom))).toBe(true);
        expect(camera.snapshot().zoom).toBe(priorZoom);

        // Attempting an out-of-range zoom is rejected with the localized
        // out-of-range error and leaves the prior zoom unchanged.
        const result = camera.zoomTo(badFactor);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error.key).toBe("error.camera.zoomOutOfRange");
        }
        expect(camera.snapshot().zoom).toBe(priorZoom);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
