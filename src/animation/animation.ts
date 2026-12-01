// Animation evaluation: pure interpolation of primitive attributes over time.
//
// This module defines the set of supported animations (`AnimationSpec`) and a
// single pure function, `evaluate`, that maps a spec + the target primitive's
// authored base state + a normalized progress `alpha in [0, 1]` to the subset
// of attribute overrides that animation contributes.
//
// Design intent (see design.md "Animation System", Requirement 9):
// - Each `AnimationSpec` is self-contained: it carries its target id, its start
//   and target values, and its easing by name. This is what makes scene-state
//   evaluation order-independent and history-independent (Req 9.5): the result
//   depends only on the spec and `alpha`, never on prior evaluations.
// - `evaluate` returns ONLY the attributes the animation animates, as a
//   `Partial<PrimitiveState>`. Non-animated attributes are absent from the
//   result so callers leave them untouched (Req 9.2, 9.3).
// - Interpolation is eased linear interpolation: an animated attribute is
//   `lerp(start, target, easing(alpha))`. Because every easing function is
//   normalized with `f(0) = 0` and `f(1) = 1`, `alpha = 0` yields exactly the
//   start values and `alpha = 1` yields exactly the target values (Req 9.4).
//
// This is a pure module with no I/O, so it can be exhaustively property-tested
// independently (see Properties 19 and 20).

import type { PrimitiveState, Vec2 } from "@core/index";
import { resolveEasing, type EasingName } from "./easing";

/**
 * A declarative, serializable description of a single animation.
 *
 * Every variant carries the id of the {@link PrimitiveState} it targets and the
 * {@link EasingName} used to reshape progress. Variants that move between two
 * explicit endpoints (`move`, `scale`, `rotate`) carry both endpoints so the
 * spec is self-contained. `fadeIn`/`fadeOut`/`highlight` derive their endpoints
 * from the target's base state at evaluation time. (Requirement 9.1)
 */
export type AnimationSpec =
  | { kind: "fadeIn"; targetId: string; easing: EasingName }
  | { kind: "fadeOut"; targetId: string; easing: EasingName }
  | { kind: "move"; targetId: string; from: Vec2; to: Vec2; easing: EasingName }
  | { kind: "scale"; targetId: string; from: number; to: number; easing: EasingName }
  | { kind: "rotate"; targetId: string; fromDeg: number; toDeg: number; easing: EasingName }
  | { kind: "highlight"; targetId: string; easing: EasingName };

/**
 * The relative size of the `highlight` emphasis at its peak.
 *
 * `highlight` is a transient emphasis whose start and end states are both the
 * base state (Req 9.1). We express the emphasis as a temporary uniform scale
 * bump: at the midpoint the target is rendered at `base.scale * (1 +
 * HIGHLIGHT_EMPHASIS)`, i.e. 20% larger, and it eases back to `base.scale` at
 * both endpoints. Scale was chosen over an opacity bump because it reads as a
 * "pop" regardless of the primitive's authored opacity and never pushes opacity
 * outside its valid `[0, 1]` range.
 */
export const HIGHLIGHT_EMPHASIS = 0.2;

/** Linear interpolation: `start` at `t = 0`, `target` at `t = 1`. */
function lerp(start: number, target: number, t: number): number {
  return start + (target - start) * t;
}

/**
 * A triangle wave over `[0, 1]`: `0` at the endpoints, `1` at the midpoint.
 *
 * `tri(0) = tri(1) = 0` and `tri(0.5) = 1`. Used by `highlight` so the emphasis
 * ramps up to the midpoint and back down, returning to the base state at both
 * ends.
 */
function triangle(alpha: number): number {
  return 1 - Math.abs(2 * alpha - 1);
}

/**
 * Evaluate an animation at normalized progress `alpha`, returning the attribute
 * overrides it contributes.
 *
 * `alpha` is the normalized progress in `[0, 1]` (for a scheduled animation,
 * `alpha = (t - startTime) / (endTime - startTime)`). The spec's easing is
 * applied to `alpha` and the result is used to linearly interpolate each
 * animated attribute between its start and target value (Req 9.4). The returned
 * object contains only the attributes this animation animates; all other
 * attributes are omitted so the caller leaves them unchanged (Req 9.2, 9.3).
 *
 * Endpoints are exact because easing is normalized (`f(0) = 0`, `f(1) = 1`): at
 * `alpha = 0` animated attributes equal their start values and at `alpha = 1`
 * they equal their target values.
 *
 * @param spec  the animation to evaluate.
 * @param base  the target primitive's authored base state, used to derive
 *              start/target values for `fadeIn`/`fadeOut`/`highlight`.
 * @param alpha normalized progress in `[0, 1]`.
 */
export function evaluate(
  spec: AnimationSpec,
  base: PrimitiveState,
  alpha: number,
): Partial<PrimitiveState> {
  const e = resolveEasing(spec.easing)(alpha);

  switch (spec.kind) {
    case "fadeIn":
      // opacity: 0 -> base.opacity
      return { opacity: lerp(0, base.opacity, e) };

    case "fadeOut":
      // opacity: base.opacity -> 0
      return { opacity: lerp(base.opacity, 0, e) };

    case "move":
      // position: from -> to, interpolated per axis
      return {
        position: {
          x: lerp(spec.from.x, spec.to.x, e),
          y: lerp(spec.from.y, spec.to.y, e),
        },
      };

    case "scale":
      // scale: from -> to
      return { scale: lerp(spec.from, spec.to, e) };

    case "rotate":
      // rotation: fromDeg -> toDeg (no normalization: the spec carries explicit
      // endpoints and Property 19 expects an exact eased lerp between them)
      return { rotation: lerp(spec.fromDeg, spec.toDeg, e) };

    case "highlight": {
      // Transient scale "pop": base at both endpoints, peak at the midpoint.
      // The triangle ramp is reshaped by the easing function. Because easing is
      // normalized (f(0)=0, f(1)=1) and triangle(0)=triangle(1)=0, the emphasis
      // fraction is exactly 0 at alpha=0 and alpha=1, returning the base state.
      const emphasis = resolveEasing(spec.easing)(triangle(alpha));
      return { scale: base.scale * (1 + HIGHLIGHT_EMPHASIS * emphasis) };
    }
  }
}
