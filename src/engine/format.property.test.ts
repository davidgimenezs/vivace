// Property-based tests for the output-format model (tasks 3.2, 3.3).
//
// These validate the orientation-derived layout mode (Property 4) and the
// centered central-80% safe zone (Property 5) across arbitrary output formats.
// See design.md "Correctness Properties" (Properties 4, 5) and "Output Format
// Model". Each property runs at least 100 fast-check iterations.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { OutputFormat } from "@core/index";
import { layoutModeFor, safeZone, type LayoutMode } from "./format";

const NUM_RUNS = 200;

/**
 * Arbitrary output format with positive integer width/height/fps in a sane
 * pixel/frame-rate range. Covers landscape, vertical, and square orientations.
 */
const outputFormatArb: fc.Arbitrary<OutputFormat> = fc.record({
  id: fc.string(),
  width: fc.integer({ min: 1, max: 10_000 }),
  height: fc.integer({ min: 1, max: 10_000 }),
  fps: fc.integer({ min: 1, max: 240 }),
});

const LAYOUT_MODES: LayoutMode[] = ["horizontal", "vertical"];

describe("Property 4: Orientation determines exactly one layout mode", () => {
  // Feature: vivace-core, Property 4: Orientation determines exactly one layout mode
  it("exposes 'vertical' iff height > width and exactly one mode otherwise", () => {
    fc.assert(
      fc.property(outputFormatArb, (fmt) => {
        const mode = layoutModeFor(fmt);

        // Exactly one of the two modes is exposed (the other is never exposed).
        expect(LAYOUT_MODES).toContain(mode);

        // Vertical iff the frame is taller than it is wide; horizontal otherwise
        // (including square formats where height === width).
        if (fmt.height > fmt.width) {
          expect(mode).toBe("vertical");
        } else {
          expect(mode).toBe("horizontal");
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 5: Safe zone is the centered central 80%", () => {
  // Feature: vivace-core, Property 5: Safe zone is the centered central 80%
  it("is the central 80% of width/height and centered (equal opposing insets)", () => {
    fc.assert(
      fc.property(outputFormatArb, (fmt) => {
        const zone = safeZone(fmt);

        // The safe-zone size is the central 80% of each dimension.
        expect(zone.width).toBeCloseTo(0.8 * fmt.width);
        expect(zone.height).toBeCloseTo(0.8 * fmt.height);

        // Top-left corner is inset by 10% on each axis.
        expect(zone.x).toBeCloseTo(0.1 * fmt.width);
        expect(zone.y).toBeCloseTo(0.1 * fmt.height);

        // Centered: left inset equals right inset, top inset equals bottom inset.
        const leftInset = zone.x;
        const rightInset = fmt.width - (zone.x + zone.width);
        const topInset = zone.y;
        const bottomInset = fmt.height - (zone.y + zone.height);
        expect(rightInset).toBeCloseTo(leftInset);
        expect(bottomInset).toBeCloseTo(topInset);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
