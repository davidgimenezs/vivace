// Projection: pure logical-unit -> pixel coordinate mapping.
//
// This module isolates the logical->pixel math required by the logical-unit
// coordinate space (Requirement 4) and the camera (Requirement 10). It is a
// pure module with no I/O and no canvas dependency, so it can be exhaustively
// property-tested independently of any rendering backend.
//
// Conventions (see design.md "Projection (pure coordinate mapping)"):
// - The logical-unit space has a fixed logical height of LOGICAL_HEIGHT units.
// - The logical origin maps to the frame center (width/2, height/2).
// - +y is up in logical space and is flipped to pixel space (+y down).
// - The camera applies a zoom factor and a center offset.

import { LOGICAL_HEIGHT, type CameraState, type OutputFormat, type Vec2 } from "@core/index";

/**
 * The logical width of a frame, derived from the format's aspect ratio.
 *
 * The logical height is fixed at {@link LOGICAL_HEIGHT}; the width scales with
 * the pixel aspect ratio `width / height`. (Requirement 4.2)
 */
export function logicalWidth(fmt: OutputFormat): number {
  return LOGICAL_HEIGHT * (fmt.width / fmt.height);
}

/**
 * The base scale in pixels per logical unit at zoom 1.0.
 *
 * This is the single uniform scale factor `height / LOGICAL_HEIGHT` applied
 * equally to both axes before the camera zoom. (Requirements 4.3, 10.1)
 */
export function pixelsPerUnit(fmt: OutputFormat): number {
  return fmt.height / LOGICAL_HEIGHT;
}

/**
 * Map a logical-space point to pixel coordinates for the given format and
 * camera.
 *
 * The effective scale is `pixelsPerUnit(fmt) * cam.zoom`. The point is offset
 * by the camera center, scaled, and placed relative to the frame center; the
 * y axis is flipped so that +y (up in logical space) maps to -y (up in pixel
 * space). (Requirements 4.1, 4.3, 4.5, 10.1)
 *
 * At the default camera (`zoom = 1`, `center = origin`) this reduces to the
 * uniform scale `height / LOGICAL_HEIGHT` with the logical origin at
 * `(width/2, height/2)`.
 */
export function logicalToPixel(p: Vec2, fmt: OutputFormat, cam: CameraState): Vec2 {
  const ppu = pixelsPerUnit(fmt) * cam.zoom;
  return {
    x: (p.x - cam.center.x) * ppu + fmt.width / 2,
    y: -(p.y - cam.center.y) * ppu + fmt.height / 2,
  };
}

/**
 * Map a pixel-space point back to logical coordinates for the given format and
 * camera: the exact inverse of {@link logicalToPixel}.
 *
 * Each axis undoes {@link logicalToPixel} step by step: the frame-center offset
 * is removed, the point is divided by the effective scale
 * `pixelsPerUnit(fmt) * cam.zoom`, the camera center is added back, and the y
 * axis is un-flipped. Round-tripping a point through `logicalToPixel` and back
 * (in either order) yields the original point up to floating-point precision.
 * (Requirements 4.1, 4.3, 4.5, 10.1)
 *
 * `cam.zoom` is always at least 0.01 per the Camera, so the effective scale is
 * strictly positive and the division is well-defined.
 */
export function pixelToLogical(p: Vec2, fmt: OutputFormat, cam: CameraState): Vec2 {
  const ppu = pixelsPerUnit(fmt) * cam.zoom;
  return {
    x: (p.x - fmt.width / 2) / ppu + cam.center.x,
    y: -(p.y - fmt.height / 2) / ppu + cam.center.y,
  };
}
