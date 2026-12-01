// Animation System: easing functions and pure animation evaluation that
// interpolates primitive attributes over time.

// Easing functions: normalized [0,1] -> [0,1] reshaping with fixed endpoints
// (task 9.1).
export {
  Easing,
  EASING_NAMES,
  resolveEasing,
  type EasingFn,
  type EasingName,
} from "./easing";

// Pure animation evaluation: AnimationSpec kinds and `evaluate` interpolating
// primitive attribute overrides via eased linear interpolation (task 9.3).
export { evaluate, HIGHLIGHT_EMPHASIS, type AnimationSpec } from "./animation";
