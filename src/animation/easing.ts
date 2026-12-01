// Easing functions for the animation system.
//
// An easing function reshapes a normalized progress value `t in [0, 1]` into
// an eased progress value, also in `[0, 1]`. Every easing function in this set
// is normalized with fixed endpoints: `f(0) = 0` and `f(1) = 1` (Requirement
// 9.6). This lets the animation evaluator interpolate any attribute with
// `lerp(start, target, easing(progress))` and be guaranteed to reach the start
// value at `progress = 0` and the target value at `progress = 1`.
//
// This is a pure module with no I/O so it can be exhaustively property-tested
// independently (see Property 21).

/**
 * An easing function maps normalized progress `[0, 1]` to eased progress
 * `[0, 1]`, with the fixed endpoints `f(0) = 0` and `f(1) = 1`. (Requirement
 * 9.6)
 */
export type EasingFn = (t: number) => number;

/**
 * The built-in easing functions, keyed by name.
 *
 * - `linear`: constant rate, `f(t) = t`.
 * - `easeIn`: slow start, quadratic acceleration.
 * - `easeOut`: fast start, quadratic deceleration.
 * - `easeInOut`: slow start and end with a faster middle (piecewise quadratic).
 */
export const Easing = {
  linear: (t: number) => t,
  easeIn: (t: number) => t * t,
  easeOut: (t: number) => 1 - (1 - t) ** 2,
  easeInOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
} satisfies Record<string, EasingFn>;

/**
 * The name of a built-in easing function. `AnimationSpec` (task 9.3) references
 * this so specs can carry an easing by name and remain serializable.
 */
export type EasingName = keyof typeof Easing;

/** Every available easing name, useful for iteration and validation. */
export const EASING_NAMES = Object.keys(Easing) as EasingName[];

/**
 * Resolve an {@link EasingName} to its {@link EasingFn}.
 *
 * Because `EasingName` is exactly the set of keys of {@link Easing}, this is a
 * total function over its domain.
 */
export function resolveEasing(name: EasingName): EasingFn {
  return Easing[name];
}
