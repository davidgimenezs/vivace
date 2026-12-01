// Backend-agnostic draw commands.
//
// A `DrawCommand` is a single, renderer-independent drawing instruction whose
// coordinates and lengths are expressed in LOGICAL units (not pixels). The
// scene engine and primitives emit `DrawCommand`s; a `Renderer` implementation
// (task 13) interprets them, projecting logical coordinates to pixels via the
// projection module. Because primitives never call rendering-backend APIs
// directly, a future backend (e.g. CanvasKit/Skia-WASM) only needs to
// reinterpret these same commands. See design.md "Renderer Abstraction".

import type { RGBA, Stroke, Vec2 } from "@core/index";

/** Horizontal text alignment. The foundation centers text on its position. */
export type TextAlign = "center";

/**
 * A single backend-agnostic drawing instruction in logical units.
 *
 * Variants:
 * - `text`    — a run of text centered on `pos`, `sizeUnits` tall.
 * - `rect`    — an axis-aligned (then rotated) rectangle centered on `pos`.
 * - `ellipse` — an ellipse centered on `pos` with logical radii `rx`/`ry`.
 * - `path`    — a poly-line / polygon through `points`, optionally `closed`.
 * - `arrow`   — a line from `from` to `to` with a triangular head.
 *
 * `fill`/`stroke` of `null` mean "no fill"/"no stroke". Colors carry their own
 * alpha; a primitive's resolved opacity is baked into that alpha when the
 * command is produced (see {@link "../engine/primitive"}).
 */
export type DrawCommand =
  | {
      kind: "text";
      pos: Vec2;
      text: string;
      sizeUnits: number;
      color: RGBA;
      fontFamily: string;
      bold: boolean;
      italic: boolean;
      align: TextAlign;
    }
  | {
      kind: "rect";
      pos: Vec2;
      widthUnits: number;
      heightUnits: number;
      fill: RGBA | null;
      stroke: Stroke | null;
      rotationDeg: number;
    }
  | {
      kind: "ellipse";
      pos: Vec2;
      rxUnits: number;
      ryUnits: number;
      fill: RGBA | null;
      stroke: Stroke | null;
    }
  | {
      kind: "path";
      points: Vec2[];
      closed: boolean;
      fill: RGBA | null;
      stroke: Stroke | null;
    }
  | {
      kind: "arrow";
      from: Vec2;
      to: Vec2;
      stroke: Stroke;
      headSizeUnits: number;
    };

/**
 * A resolved frame: the ordered list of {@link DrawCommand}s for a single point
 * in time, in logical units.
 *
 * Produced by {@link "../engine/scene-engine".SceneEngine.stateAt} by walking
 * the primitive tree and converting each primitive to its draw commands under
 * its resolved (animation-applied) state. A {@link Renderer} consumes a
 * `DisplayList` and projects it to pixels. See design.md "Scene Engine".
 */
export type DisplayList = DrawCommand[];
