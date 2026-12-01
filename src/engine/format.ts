// Output Format model: built-in named formats, orientation-derived layout mode,
// and safe-zone computation.
//
// A scene is authored once in logical units and rendered to one of several
// named `OutputFormat`s. The layout mode is derived purely from the format's
// orientation, and the safe zone is the centered central 80% of the frame.
// See design.md "Output Format Model" (Requirements 5.1, 5.3, 5.4, 5.5, 5.6).

import type { OutputFormat } from "@core/types";

/**
 * The built-in named output formats.
 *
 * Each entry defines pixel width, pixel height, and frames per second:
 * - `youtube_hd`  — 16:9 landscape, 1920x1080 @ 60fps (the default, see
 *   {@link DEFAULT_FORMAT_ID}).
 * - `vertical_hd` — 9:16 vertical, 1080x1920 @ 30fps.
 * - `square_hd`   — 1:1 square, 1080x1080 @ 30fps.
 *
 * (Requirements 5.1, 5.6)
 */
export const BUILTIN_FORMATS: OutputFormat[] = [
  { id: "youtube_hd", width: 1920, height: 1080, fps: 60 }, // 16:9, default
  { id: "vertical_hd", width: 1080, height: 1920, fps: 30 }, // 9:16
  { id: "square_hd", width: 1080, height: 1080, fps: 30 }, // 1:1
];

/**
 * The identifier of the default active output format: the 16:9 landscape
 * `youtube_hd` target. (Requirement 5.6)
 */
export const DEFAULT_FORMAT_ID = "youtube_hd";

/**
 * The layout mode exposed for a given output format orientation.
 *
 * A vertical format exposes only `"vertical"`; landscape and square formats
 * expose only `"horizontal"`. Exactly one mode is exposed for any format.
 * (Requirements 5.3, 5.5)
 */
export type LayoutMode = "horizontal" | "vertical";

/**
 * A rectangular region within a frame, in pixels.
 *
 * `x`/`y` are the top-left corner and `width`/`height` the size. Used to
 * describe the {@link safeZone} of an output format. (Requirement 5.4)
 */
export interface SafeZone {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Derive the layout mode for an output format from its orientation.
 *
 * Returns `"vertical"` when the frame is taller than it is wide, and
 * `"horizontal"` otherwise (including square formats). Exactly one mode is ever
 * returned. (Requirements 5.3, 5.5)
 */
export function layoutModeFor(fmt: OutputFormat): LayoutMode {
  return fmt.height > fmt.width ? "vertical" : "horizontal";
}

/**
 * Compute the safe zone for an output format: the central 80% of the frame
 * width and height, centered within the frame.
 *
 * The region is inset by 10% on each side, yielding `x = 0.1 * width`,
 * `y = 0.1 * height`, `width = 0.8 * width`, `height = 0.8 * height` (in
 * pixels). (Requirement 5.4)
 */
export function safeZone(fmt: OutputFormat): SafeZone {
  return {
    x: 0.1 * fmt.width,
    y: 0.1 * fmt.height,
    width: 0.8 * fmt.width,
    height: 0.8 * fmt.height,
  };
}
