import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { LOGICAL_HEIGHT, type CameraState, type OutputFormat, type Vec2 } from "@core/index";
import { logicalWidth, logicalToPixel, pixelToLogical } from "@render/projection";

// Property-based tests for the pure Projection module (Properties 1-3 in
// design.md "Correctness Properties"). Each property runs at least 100
// iterations and constrains generators to finite, reasonable ranges so the
// float math stays well-conditioned (no NaN / Infinity).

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

// A valid camera: zoom within the accepted [0.01, 100] band, finite center.
const camera: fc.Arbitrary<CameraState> = fc.record({
  zoom: fc.double({ min: 0.01, max: 100, noNaN: true, noDefaultInfinity: true }),
  center: fc.record({ x: logicalCoord, y: logicalCoord }),
});

// A fraction in [0, 1] used to place a pixel coordinate inside a frame whose
// dimensions are only known per-run (so generated pixels stay in-frame).
const frameFraction = fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true });

// A finite logical-space coordinate component in a tight band: keeps the
// round-trip float math well-conditioned for a high-precision comparison.
const boundedCoord = fc.double({ min: -100, max: 100, noNaN: true, noDefaultInfinity: true });

const boundedPoint: fc.Arbitrary<Vec2> = fc.record({ x: boundedCoord, y: boundedCoord });

// A camera with a bounded (but still arbitrary) center, paired with the same
// [0.01, 100] zoom band the real Camera enforces.
const boundedCamera: fc.Arbitrary<CameraState> = fc.record({
  zoom: fc.double({ min: 0.01, max: 100, noNaN: true, noDefaultInfinity: true }),
  center: boundedPoint,
});

const defaultCamera: CameraState = { zoom: 1.0, center: { x: 0, y: 0 } };

describe("Projection inverse — property-based", () => {
  // Feature: vivace-core, Property: pixel<->logical projection is invertible.
  // pixelToLogical is the exact inverse of logicalToPixel: round-tripping a
  // logical point through logicalToPixel and back recovers the original point,
  // and round-tripping an in-frame pixel coordinate the other way recovers it
  // too, up to floating-point precision.
  // Validates: Requirements 4.1, 4.3, 4.5, 10.1
  it("Property: pixelToLogical inverts logicalToPixel (logical round-trip)", () => {
    fc.assert(
      fc.property(boundedPoint, outputFormat, boundedCamera, (p, fmt, cam) => {
        const round = pixelToLogical(logicalToPixel(p, fmt, cam), fmt, cam);
        // 6 digits (≈5e-7) proves invertibility with a wide margin over the
        // worst-case float error: at a large zoom (ppu up to ~9e4) combined with
        // a large camera center, the round-trip's absolute error reaches ~1e-9,
        // which a 9-digit (5e-10) bound would flag for the rare generated corner.
        expect(round.x).toBeCloseTo(p.x, 6);
        expect(round.y).toBeCloseTo(p.y, 6);
      }),
      { numRuns: 200 }
    );
  });

  // Feature: vivace-core, Property: pixel<->logical projection is invertible.
  // The reverse round-trip: an arbitrary in-frame pixel coordinate mapped to
  // logical space and back lands on the original pixel.
  // Validates: Requirements 4.1, 4.3, 4.5, 10.1
  it("Property: logicalToPixel inverts pixelToLogical (pixel round-trip)", () => {
    fc.assert(
      fc.property(
        frameFraction,
        frameFraction,
        outputFormat,
        boundedCamera,
        (fx, fy, fmt, cam) => {
          // An in-frame pixel coordinate derived from the per-run dimensions.
          const px: Vec2 = { x: fx * fmt.width, y: fy * fmt.height };
          const round = logicalToPixel(pixelToLogical(px, fmt, cam), fmt, cam);
          // 4 digits (≈5e-5 px): pixel magnitudes run to ~8e3 and divide by a
          // tiny zoom before multiplying back, so the round-trip's absolute
          // pixel error is larger than the logical one; 4 digits stays a wide,
          // sub-pixel margin while keeping the property non-flaky.
          expect(round.x).toBeCloseTo(px.x, 4);
          expect(round.y).toBeCloseTo(px.y, 4);
        }
      ),
      { numRuns: 200 }
    );
  });
});

describe("Projection — property-based", () => {
  // Feature: vivace-core, Property 1: For any logical-space point, any Output_Format, and any valid camera state (zoom in [0.01, 100], any center), logicalToPixel(p, fmt, cam) equals ((p.x - cam.center.x) · ppu + fmt.width/2, -(p.y - cam.center.y) · ppu + fmt.height/2) where ppu = (fmt.height / 9) · cam.zoom; in particular, at the default camera the logical origin maps to (fmt.width/2, fmt.height/2) and the same uniform scale fmt.height/9 applies to both axes.
  // Validates: Requirements 4.1, 4.3, 4.5, 10.1, 10.2, 10.3
  it("Property 1: projection correctness under format and camera", () => {
    fc.assert(
      fc.property(logicalPoint, outputFormat, camera, (p, fmt, cam) => {
        const ppu = (fmt.height / LOGICAL_HEIGHT) * cam.zoom;
        const expectedX = (p.x - cam.center.x) * ppu + fmt.width / 2;
        const expectedY = -(p.y - cam.center.y) * ppu + fmt.height / 2;

        const px = logicalToPixel(p, fmt, cam);
        expect(px.x).toBeCloseTo(expectedX);
        expect(px.y).toBeCloseTo(expectedY);

        // At the default camera the logical origin lands at the frame center,
        // and the uniform scale fmt.height/9 applies equally to both axes.
        const origin = logicalToPixel({ x: 0, y: 0 }, fmt, defaultCamera);
        expect(origin.x).toBeCloseTo(fmt.width / 2);
        expect(origin.y).toBeCloseTo(fmt.height / 2);

        const uniformScale = fmt.height / LOGICAL_HEIGHT;
        const unit = logicalToPixel({ x: 1, y: 1 }, fmt, defaultCamera);
        // +x displacement from center == uniformScale; +y is flipped so the
        // displacement from center is -uniformScale. Equal magnitude on both
        // axes confirms a single uniform scale.
        expect(unit.x - fmt.width / 2).toBeCloseTo(uniformScale);
        expect(fmt.height / 2 - unit.y).toBeCloseTo(uniformScale);
      }),
      { numRuns: 200 }
    );
  });

  // Feature: vivace-core, Property 2: For any Output_Format, the computed logical width equals 9 · (fmt.width / fmt.height) while the logical height remains 9.
  // Validates: Requirements 4.2
  it("Property 2: logical width from aspect ratio", () => {
    fc.assert(
      fc.property(outputFormat, (fmt) => {
        expect(logicalWidth(fmt)).toBeCloseTo(LOGICAL_HEIGHT * (fmt.width / fmt.height));
        // The logical height is the fixed constant, independent of the format.
        expect(LOGICAL_HEIGHT).toBe(9);
      }),
      { numRuns: 200 }
    );
  });

  // Feature: vivace-core, Property 3: For any logical-space point and any two Output_Formats that share the same aspect ratio (even with different resolutions), the ratio of the projected pixel-x to frame width and the ratio of the projected pixel-y to frame height are identical across the two formats.
  // Validates: Requirements 4.4
  it("Property 3: resolution independence at equal aspect ratio", () => {
    fc.assert(
      fc.property(
        logicalPoint,
        outputFormat,
        fc.integer({ min: 2, max: 10 }),
        (p, fmt, multiplier) => {
          // A second format at the same aspect ratio but a different (integer
          // multiple) resolution.
          const scaled: OutputFormat = {
            id: "fmt_scaled",
            width: fmt.width * multiplier,
            height: fmt.height * multiplier,
            fps: fmt.fps,
          };

          const a = logicalToPixel(p, fmt, defaultCamera);
          const b = logicalToPixel(p, scaled, defaultCamera);

          // Normalized coordinates (fraction of the frame) are resolution
          // independent for formats sharing an aspect ratio.
          expect(a.x / fmt.width).toBeCloseTo(b.x / scaled.width);
          expect(a.y / fmt.height).toBeCloseTo(b.y / scaled.height);
        }
      ),
      { numRuns: 200 }
    );
  });
});
