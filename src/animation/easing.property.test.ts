import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { Easing, EASING_NAMES, resolveEasing } from "@animation/easing";

// Property-based test for the pure Easing module (Property 21 in design.md
// "Correctness Properties"). It runs at least 100 iterations and constrains the
// generators to the easing domain: a name drawn from the full built-in set and
// a finite progress fraction in [0, 1].

// A small tolerance for float comparisons of the in-range bound. The easing
// functions are simple polynomials, so a tight epsilon is appropriate.
const EPSILON = 1e-9;

// Progress fraction p in [0, 1], finite (no NaN / Infinity).
const progress = fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true });

// An easing name drawn from the full provided set.
const easingName = fc.constantFrom(...EASING_NAMES);

describe("Easing — property-based", () => {
  // Feature: vivace-core, Property 21: For any easing function in the provided set and any progress fraction `p` in `[0.0, 1.0]`, the eased value lies in `[0.0, 1.0]`, with `easing(0.0) = 0.0` and `easing(1.0) = 1.0`.
  // Validates: Requirements 9.6
  it("Property 21: easing functions are normalized with fixed endpoints", () => {
    fc.assert(
      fc.property(easingName, progress, (name, p) => {
        const easing = resolveEasing(name);

        // The eased value of any progress fraction lies within [0, 1] (with a
        // small epsilon tolerance for float rounding at the bounds).
        const eased = easing(p);
        expect(eased).toBeGreaterThanOrEqual(0 - EPSILON);
        expect(eased).toBeLessThanOrEqual(1 + EPSILON);

        // Fixed endpoints: f(0) = 0 and f(1) = 1 for every easing function.
        expect(easing(0)).toBeCloseTo(0);
        expect(easing(1)).toBeCloseTo(1);
      }),
      { numRuns: 200 }
    );
  });

  // Sanity check that the generated names cover the whole exported set, so the
  // property above is exercised against every easing function.
  it("covers every built-in easing function", () => {
    expect(EASING_NAMES.sort()).toEqual(Object.keys(Easing).sort());
  });
});
