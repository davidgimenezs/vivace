// Backend-agnostic Renderer abstraction.
//
// The renderer consumes a backend-agnostic display list (`DrawCommand[]`, in
// logical units) plus an `OutputFormat` and `CameraState`, and draws to a
// surface. The scene engine depends ONLY on this interface — primitives emit
// `DrawCommand`s and never call rendering-backend APIs directly. A future
// backend (e.g. CanvasKit / Skia-WASM) only needs to reinterpret the same
// commands without touching the scene engine (Requirement 12.4 /
// renderer-independence goal). See design.md "Renderer Abstraction".
//
// This module defines the abstraction only; the Canvas 2D implementation
// (`Canvas2DRenderer`) is provided separately (task 13.2).

import type { CameraState, OutputFormat, RGBA } from "@core/index";
import type { DrawCommand } from "./draw-command";

/**
 * A render surface, described by its pixel dimensions.
 *
 * Dimensions are in PIXELS (the format's output resolution), as opposed to the
 * logical units used by {@link DrawCommand}s.
 */
export interface RenderTarget {
  /** Surface width in pixels. */
  readonly width: number;
  /** Surface height in pixels. */
  readonly height: number;
}

/**
 * A backend-agnostic renderer.
 *
 * Usage is a per-frame cycle: {@link Renderer.beginFrame} to clear and bind the
 * format + camera, one or more {@link Renderer.submit} calls to draw resolved
 * display lists, then {@link Renderer.endFrame} to finalize. After a frame is
 * finalized, {@link Renderer.readPixels} returns its RGBA pixel buffer (used by
 * the export/encoding pipeline).
 */
export interface Renderer {
  /**
   * Begin a frame: clear to `background`, and bind `format` + `camera` so that
   * subsequent {@link Renderer.submit} calls project logical units to pixels
   * consistently for this frame.
   */
  beginFrame(format: OutputFormat, camera: CameraState, background: RGBA): void;

  /**
   * Draw a resolved display list expressed in logical units. The renderer is
   * responsible for projecting logical coordinates and lengths to pixels.
   */
  submit(commands: DrawCommand[]): void;

  /** Finalize the current frame. */
  endFrame(): void;

  /**
   * Read back the current frame as a flat RGBA8888 pixel buffer
   * (`width × height × 4` bytes, row-major), for export.
   */
  readPixels(): Uint8ClampedArray;

  /** The surface this renderer draws to. */
  readonly target: RenderTarget;
}
