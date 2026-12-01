// Core value types for vivace-core.
//
// These are the foundational, backend-agnostic value types shared across the
// scene engine, animation system, renderer, camera, and persistence layers.
// They are plain data (no behavior) so they remain trivially serializable and
// property-testable. See design.md "Data Models" / "Core Value Types".

/** A point or vector in logical-unit space. */
export interface Vec2 {
  x: number;
  y: number;
}

/**
 * An RGBA color.
 *
 * `r`, `g`, `b` are in the range 0..255 (inclusive); `a` (alpha) is in the
 * range 0..1 where 0 is fully transparent and 1 is fully opaque.
 */
export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** A stroke style: a color plus a width expressed in logical units. */
export interface Stroke {
  color: RGBA;
  /** Stroke width in logical units. */
  widthUnits: number;
}

/**
 * The animatable visual state of a primitive.
 *
 * - `position` is in logical units.
 * - `opacity` is in the range [0.0, 1.0].
 * - `scale` is in the range (0.0, 1000.0] for user-set values; 0.0 may be
 *   reached only via animation interpolation endpoints (renders invisible).
 * - `rotation` is in degrees, stored normalized into [0.0, 360.0).
 */
export interface PrimitiveState {
  position: Vec2;
  opacity: number;
  scale: number;
  rotation: number;
}

/**
 * A named rendering target defined by pixel dimensions and a frame rate.
 *
 * The logical width of a scene is derived from this format's aspect ratio
 * (`width / height`) while the logical height is fixed at {@link LOGICAL_HEIGHT}.
 */
export interface OutputFormat {
  /** Stable identifier, e.g. "youtube_hd". */
  id: string;
  /** Frame width in pixels. */
  width: number;
  /** Frame height in pixels. */
  height: number;
  /** Frames per second. */
  fps: number;
}

/**
 * The camera's view state.
 *
 * - `zoom` of 1.0 renders content unscaled; larger values zoom in.
 * - `center` is the logical-space point the frame is centered on.
 */
export interface CameraState {
  zoom: number;
  center: Vec2;
}

/**
 * The fixed logical height of the coordinate space, in logical units.
 *
 * A scene is authored once in logical units with this fixed height; the logical
 * width is derived per Output_Format from its aspect ratio. (Requirement 4.1)
 */
export const LOGICAL_HEIGHT = 9.0;
