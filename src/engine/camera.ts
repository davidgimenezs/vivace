// Camera: controls the visible region of a Scene through zoom and pan.
//
// This module implements the camera's state surface (task 12.1): zooming to a
// factor with inclusive-bound validation (Requirements 10.2, 10.5), panning to a
// logical-space center while preserving zoom (Requirement 10.3), and snapshotting
// the current state. The camera only holds state; the actual scaling/centering
// is performed by `logicalToPixel` in the Projection module, shared with the
// renderer. See design.md "Camera".

import type { CameraState, LocalizedError, Result, Vec2 } from "@core/index";
import { err, localizedError, ok } from "@core/index";

/** Minimum accepted zoom factor (inclusive). (Requirement 10.5) */
const MIN_ZOOM = 0.01;
/** Maximum accepted zoom factor (inclusive). (Requirement 10.5) */
const MAX_ZOOM = 100;

/**
 * Controls the visible region of a Scene through zoom and pan.
 *
 * The camera initializes with a zoom factor of 1.0 and its center at the
 * logical-space origin, so the full logical-unit space of the active output
 * format is visible (Requirement 10.4). It stores only view state; projection
 * (the actual logical-to-pixel scaling and centering) lives in the Projection
 * module, shared with the renderer.
 */
export class Camera {
  /** Current view state; starts unscaled and centered on the origin (Req 10.4). */
  private state: CameraState = { zoom: 1.0, center: { x: 0, y: 0 } };

  /**
   * Set the camera zoom factor.
   *
   * Accepts any factor within the inclusive range [0.01, 100] (both bounds are
   * accepted, including exactly 100.0) and updates the zoom (Requirement 10.2).
   * A factor that is zero, negative, or otherwise outside that range is
   * rejected: the current zoom is preserved unchanged and a localized
   * `error.camera.zoomOutOfRange` error carrying the rejected `zoom` value is
   * returned (Requirement 10.5).
   */
  zoomTo(factor: number): Result<void, LocalizedError> {
    if (!(factor >= MIN_ZOOM && factor <= MAX_ZOOM)) {
      // Covers zero, negative, out-of-range, and NaN: zoom is left unchanged.
      return err(
        localizedError("error.camera.zoomOutOfRange", { zoom: String(factor) }),
      );
    }
    this.state.zoom = factor;
    return ok(undefined);
  }

  /**
   * Center the camera on the given logical-space position, preserving the
   * current zoom factor (Requirement 10.3). The center is stored as a copy so
   * later mutation of the caller's vector does not affect camera state.
   */
  panTo(center: Vec2): void {
    this.state.center = { x: center.x, y: center.y };
  }

  /**
   * A defensive copy of the current camera state, so callers cannot mutate the
   * camera's internal state through the returned value.
   */
  snapshot(): CameraState {
    return {
      zoom: this.state.zoom,
      center: { x: this.state.center.x, y: this.state.center.y },
    };
  }
}
