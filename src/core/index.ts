// Core value types and the Result/error model.
//
// Public surface of the foundational `@core` module: backend-agnostic value
// types (Vec2, RGBA, Stroke, PrimitiveState, OutputFormat, CameraState), the
// LOGICAL_HEIGHT constant, and the Result/LocalizedError model used by all
// failable operations across the engine.
export type {
  Vec2,
  RGBA,
  Stroke,
  PrimitiveState,
  OutputFormat,
  CameraState,
} from "./types";
export { LOGICAL_HEIGHT } from "./types";

export type { Result, LocalizedError } from "./result";
export { ok, err, isOk, isErr, localizedError } from "./result";
