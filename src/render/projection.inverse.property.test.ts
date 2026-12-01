import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { CameraState, OutputFormat, Vec2 } from "@core/index";
import { logicalToPixel, pixelToLogical } from "@render/projection";

// Property-based test for the pure Projection inverse (task 2.1). `pixelToLogical`
// is the exact mathematical inverse of `logicalToPixel`; round-tripping a finite
// logical point through `logicalToPixel` and back must recover the original
// point up to floating-point precision. Generators are constrained to the valid
// input space (finite coordinates, positive integer dimensions, zoom in the
// accepted [0.01, 100] band) so the float math stays well-conditioned.

// A finite logical-space coordinate component in a sane authoring range.
const logicalCoord = fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true });

// A finite logical-space point.
const logicalPoint: fc.Arbitrary<Vec2> = fc.record({ x: logicalCoord, y: logicalCoord });

// A valid Output_Format: positive integer pixel dimensions and a positive fps.
const outputFormat: fc.Arbitrary<OutputFormat> = fc.record({
  id: fc.constant("fmt"),
  width: fc.integer({ min: 1, max: 8000 }),
  height: fc.integer({ min: 1, max: 8000 }),
  fps: fc.integer({ min: 1, max: 240 }),
});

// A valid camera: zoom within the accepted [0.01, 100] band (strictly > 0),
// finite center.
const camera: fc.Arbitrary<CameraState> = fc.record({
  zoom: fc.double({ min: 0.01, max: 100, noNaN: true, noDefaultInfinity: true }),
  center: fc.record({ x: logicalCoord, y: logicalCoord }),
});

describe("Projection inverse — property-based", () => {
  // Feature: vivace-core, Property: pixelToLogical inverts logicalToPixel
  it("recovers the original logical point through logicalToPixel then pixelToLogical", () => {
    fc.assert(
      fc.property(logicalPoint, outputFormat, camera, (p, fmt, cam) => {
        const round = pixelToLogical(logicalToPixel(p, fmt, cam), fmt, cam);
        // Round-tripping recovers the original point up to floating-point
        // precision. At small zoom and large dimensions the intermediate pixel
        // magnitudes grow, so a slightly relaxed precision keeps the property
        // robust without admitting genuine inversion errors.
        expect(round.x).toBeCloseTo(p.x, 6);
        expect(round.y).toBeCloseTo(p.y, 6);
      }),
      { numRuns: 200 }
    );
  });
});
