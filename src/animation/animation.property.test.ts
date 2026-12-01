import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { PrimitiveState } from "@core/index";
import {
  evaluate,
  HIGHLIGHT_EMPHASIS,
  type AnimationSpec,
} from "@animation/animation";
import { EASING_NAMES, resolveEasing } from "@animation/easing";

// Property-based tests for the pure animation `evaluate` function (Properties
// 19 and 20 in design.md "Correctness Properties"). Each property runs at least
// 100 iterations and constrains its generators to the valid input space:
// finite, in-range attribute values and a normalized progress fraction in
// [0, 1].

// A tight epsilon for float comparisons. `evaluate` replicates the exact lerp
// arithmetic these expectations use, so differences should be at the ulp level;
// 9 fractional digits is comfortably loose for the bounded magnitudes below.
const PRECISION = 9;

// A finite (no NaN / Infinity) double in [min, max].
const finite = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true, noDefaultInfinity: true });

// Normalized progress fraction alpha in [0, 1].
const alpha = finite(0, 1);

// An easing name drawn from the full built-in set.
const easingName = fc.constantFrom(...EASING_NAMES);

// A point in logical space with bounded coordinates.
const vec2 = fc.record({ x: finite(-100, 100), y: finite(-100, 100) });

// A target id; its exact value never affects evaluation, so any string works.
const targetId = fc.string();

// A base PrimitiveState with in-range values for each attribute: opacity in
// [0, 1], scale in (0, 1000], rotation in [0, 360). Chosen so the derived
// fadeIn/fadeOut/highlight endpoints are themselves valid.
const baseState: fc.Arbitrary<PrimitiveState> = fc.record({
  position: vec2,
  opacity: finite(0, 1),
  scale: finite(0.01, 1000),
  rotation: finite(0, 360),
});

// Generators for each AnimationSpec kind. The from/target endpoints are
// independent so the interpolation is exercised across the whole input space.
const fadeInSpec = fc
  .record({ targetId, easing: easingName })
  .map(({ targetId, easing }): AnimationSpec => ({ kind: "fadeIn", targetId, easing }));

const fadeOutSpec = fc
  .record({ targetId, easing: easingName })
  .map(({ targetId, easing }): AnimationSpec => ({ kind: "fadeOut", targetId, easing }));

const moveSpec = fc
  .record({ targetId, from: vec2, to: vec2, easing: easingName })
  .map(({ targetId, from, to, easing }): AnimationSpec => ({
    kind: "move",
    targetId,
    from,
    to,
    easing,
  }));

const scaleSpec = fc
  .record({ targetId, from: finite(0.01, 1000), to: finite(0.01, 1000), easing: easingName })
  .map(({ targetId, from, to, easing }): AnimationSpec => ({
    kind: "scale",
    targetId,
    from,
    to,
    easing,
  }));

const rotateSpec = fc
  .record({ targetId, fromDeg: finite(-720, 720), toDeg: finite(-720, 720), easing: easingName })
  .map(({ targetId, fromDeg, toDeg, easing }): AnimationSpec => ({
    kind: "rotate",
    targetId,
    fromDeg,
    toDeg,
    easing,
  }));

const highlightSpec = fc
  .record({ targetId, easing: easingName })
  .map(({ targetId, easing }): AnimationSpec => ({ kind: "highlight", targetId, easing }));

// Every spec kind, including the transient `highlight`.
const anySpec = fc.oneof(
  fadeInSpec,
  fadeOutSpec,
  moveSpec,
  scaleSpec,
  rotateSpec,
  highlightSpec,
);

// Linear interpolation, replicating the implementation's exact arithmetic.
const lerp = (start: number, target: number, t: number) => start + (target - start) * t;

describe("evaluate — property-based", () => {
  // Feature: vivace-core, Property 19: Animation evaluation is eased linear interpolation
  // Validates: Requirements 9.1, 9.2, 9.3, 9.4
  it("Property 19: animation evaluation is eased linear interpolation", () => {
    fc.assert(
      fc.property(anySpec, baseState, alpha, (spec, base, a) => {
        const out = evaluate(spec, base, a);
        const e = resolveEasing(spec.easing)(a);
        const start = evaluate(spec, base, 0);
        const end = evaluate(spec, base, 1);

        switch (spec.kind) {
          case "fadeIn": {
            // Only opacity is animated; everything else is left untouched.
            expect(Object.keys(out)).toEqual(["opacity"]);
            // Intermediate: eased lerp from 0 to base.opacity (Req 9.4).
            expect(out.opacity).toBeCloseTo(lerp(0, base.opacity, e), PRECISION);
            // Endpoints: start value at alpha=0, target value at alpha=1.
            expect(start.opacity).toBeCloseTo(0, PRECISION);
            expect(end.opacity).toBeCloseTo(base.opacity, PRECISION);
            break;
          }

          case "fadeOut": {
            expect(Object.keys(out)).toEqual(["opacity"]);
            expect(out.opacity).toBeCloseTo(lerp(base.opacity, 0, e), PRECISION);
            expect(start.opacity).toBeCloseTo(base.opacity, PRECISION);
            expect(end.opacity).toBeCloseTo(0, PRECISION);
            break;
          }

          case "move": {
            expect(Object.keys(out)).toEqual(["position"]);
            // Each axis is interpolated independently.
            expect(out.position?.x).toBeCloseTo(lerp(spec.from.x, spec.to.x, e), PRECISION);
            expect(out.position?.y).toBeCloseTo(lerp(spec.from.y, spec.to.y, e), PRECISION);
            expect(start.position?.x).toBeCloseTo(spec.from.x, PRECISION);
            expect(start.position?.y).toBeCloseTo(spec.from.y, PRECISION);
            expect(end.position?.x).toBeCloseTo(spec.to.x, PRECISION);
            expect(end.position?.y).toBeCloseTo(spec.to.y, PRECISION);
            break;
          }

          case "scale": {
            expect(Object.keys(out)).toEqual(["scale"]);
            expect(out.scale).toBeCloseTo(lerp(spec.from, spec.to, e), PRECISION);
            expect(start.scale).toBeCloseTo(spec.from, PRECISION);
            expect(end.scale).toBeCloseTo(spec.to, PRECISION);
            break;
          }

          case "rotate": {
            expect(Object.keys(out)).toEqual(["rotation"]);
            expect(out.rotation).toBeCloseTo(lerp(spec.fromDeg, spec.toDeg, e), PRECISION);
            expect(start.rotation).toBeCloseTo(spec.fromDeg, PRECISION);
            expect(end.rotation).toBeCloseTo(spec.toDeg, PRECISION);
            break;
          }

          case "highlight": {
            // `highlight` is a transient emphasis whose start and target states
            // are both the base state (Req 9.1): it returns to base.scale at
            // both endpoints and never leaves the bounded emphasis band in
            // between. Only scale is animated.
            expect(Object.keys(out)).toEqual(["scale"]);
            expect(start.scale).toBeCloseTo(base.scale, PRECISION);
            expect(end.scale).toBeCloseTo(base.scale, PRECISION);
            const lo = base.scale;
            const hi = base.scale * (1 + HIGHLIGHT_EMPHASIS);
            expect(out.scale).toBeGreaterThanOrEqual(lo - 1e-9);
            expect(out.scale).toBeLessThanOrEqual(hi + 1e-9);
            break;
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: vivace-core, Property 20: Evaluation is deterministic and history-independent
  // Validates: Requirements 9.5
  it("Property 20: evaluation is deterministic and history-independent", () => {
    fc.assert(
      fc.property(
        anySpec,
        baseState,
        alpha,
        fc.array(alpha, { maxLength: 12 }),
        (spec, base, a, history) => {
          // A reference result for the query (spec, base, a).
          const reference = evaluate(spec, base, a);

          // Repeating the identical call yields an identical result.
          expect(evaluate(spec, base, a)).toEqual(reference);

          // History-independence: evaluating at arbitrary other times first
          // does not change the result for the query time.
          for (const h of history) evaluate(spec, base, h);
          expect(evaluate(spec, base, a)).toEqual(reference);

          // Order-independence: evaluating that history in the reverse order
          // also leaves the query result unchanged.
          for (const h of [...history].reverse()) evaluate(spec, base, h);
          expect(evaluate(spec, base, a)).toEqual(reference);
        },
      ),
      { numRuns: 200 },
    );
  });
});
