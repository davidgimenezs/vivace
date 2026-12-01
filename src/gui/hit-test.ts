// Hit-testing for direct manipulation on the preview canvas.
//
// Pure, DOM-free geometry that resolves which primitive sits under a logical
// -space point, and the logical bounding box of any primitive. Both the
// selection/drag pointer logic and the selection-highlight overlay in the
// preview build on these helpers so the box used to PICK a primitive is exactly
// the box drawn AROUND it (a single source of truth per kind).
//
// Boxes are defined per primitive kind in LOGICAL units, in the primitive's
// LOCAL frame (relative to its `position`, before scale/rotation are folded into
// the world). Scale is baked into the local extents; rotation is handled at the
// boundary — {@link hitTest} rotates the click into local space, while
// {@link logicalBounds} rotates the box corners into world space and returns the
// axis-aligned bounds. Containers carry no own geometry, so selection always
// resolves to the leaf primitive under the cursor (Requirement 13.1 authoring).
//
// Hit-testing uses each primitive's AUTHORED state (position/scale/rotation),
// matching the GUI's transform setters and `movePrimitive`; this is the state a
// user directly manipulates, independent of the animation-resolved state the
// preview happens to render at the current playhead.

import type { Vec2 } from "@core/index";
import {
  ArrowPrimitive,
  CodeBlock,
  ContainerPrimitive,
  Primitive,
  ShapePrimitive,
  TextPrimitive,
} from "@engine/index";

/** An axis-aligned bounding box in logical units. */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Pick tolerance in logical units. Every box is expanded by this much on all
 * sides so thin elements (an arrow's line) and tiny/empty elements (empty text,
 * an empty code block) remain selectable and show a visible highlight.
 */
export const PICK_TOLERANCE = 0.1;

/**
 * The local-frame box of a primitive — centered/anchored relative to its
 * `position`, with `scale` already folded in — or `null` for primitives with no
 * own geometry (containers) and unknown kinds.
 *
 * Per kind (matching the layout each primitive's `toDrawCommands` uses):
 * - Text: width ≈ chars * sizeUnits * scale * 0.6, height ≈ sizeUnits * scale,
 *   centered on position (empty text falls back to a one-glyph minimum width).
 * - Shape: width*scale × height*scale, centered on position (the ellipse uses
 *   its bounding box).
 * - Arrow: the box covering the scaled `fromOffset`..`toOffset` endpoints.
 * - CodeBlock: width ≈ longestLine * sizeUnits * scale * 0.6, height ≈
 *   lineCount * sizeUnits * scale * 1.2, anchored at position and growing right
 *   (+x) and downward (-y), so y spans [position.y - height .. position.y].
 */
function localBox(primitive: Primitive): Bounds | null {
  if (primitive instanceof TextPrimitive) {
    const size = primitive.sizeUnits * primitive.scale;
    const chars = Math.max(primitive.text.length, 1);
    const halfW = (chars * size * 0.6) / 2;
    const halfH = size / 2;
    return { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  }
  if (primitive instanceof ShapePrimitive) {
    const halfW = (primitive.size.width * primitive.scale) / 2;
    const halfH = (primitive.size.height * primitive.scale) / 2;
    return { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  }
  if (primitive instanceof ArrowPrimitive) {
    const fx = primitive.fromOffset.x * primitive.scale;
    const fy = primitive.fromOffset.y * primitive.scale;
    const tx = primitive.toOffset.x * primitive.scale;
    const ty = primitive.toOffset.y * primitive.scale;
    return {
      minX: Math.min(fx, tx),
      minY: Math.min(fy, ty),
      maxX: Math.max(fx, tx),
      maxY: Math.max(fy, ty),
    };
  }
  if (primitive instanceof CodeBlock) {
    const glyph = primitive.sizeUnits * primitive.scale;
    const advance = glyph * 0.6;
    const lineHeight = glyph * 1.2;
    const longest = primitive.lines.reduce((max, line) => {
      const len = line.tokens.reduce((sum, tok) => sum + tok.text.length, 0);
      return Math.max(max, len);
    }, 0);
    const width = Math.max(longest, 1) * advance;
    const height = primitive.lineCount() * lineHeight;
    return { minX: 0, minY: -height, maxX: width, maxY: 0 };
  }
  // Containers (and any unknown kind) have no own pickable geometry.
  return null;
}

/** Expand a box by `t` on every side. */
function expand(box: Bounds, t: number): Bounds {
  return { minX: box.minX - t, minY: box.minY - t, maxX: box.maxX + t, maxY: box.maxY + t };
}

/**
 * The axis-aligned logical bounding box of `primitive` in WORLD space (with the
 * pick tolerance applied), or `null` for primitives with no own geometry.
 *
 * The padded local box is rotated by the primitive's `rotation` (degrees, CCW in
 * logical space — the same convention `ArrowPrimitive`/`ShapePrimitive` use) and
 * translated by its `position`; the returned bounds are the axis-aligned hull of
 * the rotated corners. The preview projects these bounds through
 * {@link logicalToPixel} to size the selection-highlight overlay, so the
 * highlight tracks exactly what {@link hitTest} would select.
 */
export function logicalBounds(primitive: Primitive): Bounds | null {
  const box = localBox(primitive);
  if (box === null) {
    return null;
  }
  const padded = expand(box, PICK_TOLERANCE);
  const rad = (primitive.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const { x: ox, y: oy } = primitive.position;
  const corners: Vec2[] = [
    { x: padded.minX, y: padded.minY },
    { x: padded.maxX, y: padded.minY },
    { x: padded.maxX, y: padded.maxY },
    { x: padded.minX, y: padded.maxY },
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    const wx = ox + c.x * cos - c.y * sin;
    const wy = oy + c.x * sin + c.y * cos;
    minX = Math.min(minX, wx);
    minY = Math.min(minY, wy);
    maxX = Math.max(maxX, wx);
    maxY = Math.max(maxY, wy);
  }
  return { minX, minY, maxX, maxY };
}

/** Whether `point` (logical units) falls inside `primitive`'s padded local box. */
function hits(primitive: Primitive, point: Vec2): boolean {
  const box = localBox(primitive);
  if (box === null) {
    return false;
  }
  const padded = expand(box, PICK_TOLERANCE);
  // Map the world point into the primitive's local frame: translate by -position
  // then rotate by -rotation (inverse of the world transform above).
  const dx = point.x - primitive.position.x;
  const dy = point.y - primitive.position.y;
  const rad = (primitive.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  return lx >= padded.minX && lx <= padded.maxX && ly >= padded.minY && ly <= padded.maxY;
}

/**
 * The TOPMOST primitive whose bounding region contains `logicalPoint`, or `null`
 * when nothing is hit.
 *
 * The tree is walked in the same order `stateAt`/`toDrawCommands` emit draw
 * commands — children in array order, with containers composing their children
 * in place — so the LAST matching leaf in that traversal is the one drawn on top
 * and is the one returned. Containers themselves are never returned (they have
 * no own geometry); selection resolves to the leaf under the cursor.
 */
export function hitTest(root: ContainerPrimitive, logicalPoint: Vec2): Primitive | null {
  let found: Primitive | null = null;
  const visit = (container: ContainerPrimitive): void => {
    for (const child of container.children) {
      if (child instanceof ContainerPrimitive) {
        visit(child);
      } else if (hits(child, logicalPoint)) {
        // Later-drawn matches overwrite earlier ones, so `found` ends on top.
        found = child;
      }
    }
  };
  visit(root);
  return found;
}
