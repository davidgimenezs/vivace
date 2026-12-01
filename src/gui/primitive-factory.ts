// Factory for the primitives the object panel can add.
//
// Each entry builds a sensibly-defaulted primitive of one kind so a freshly
// added object is visible in the preview and immediately editable. The created
// objects are ordinary engine primitives constructed through their public
// constructors, so the scene the GUI builds is indistinguishable from one a
// project file reconstructs (Requirement 13.5). New primitives carry the
// engine's default base state (origin, opacity 1, scale 1, rotation 0,
// Requirement 6.6); only kind-specific geometry/appearance is set here.

import {
  ArrowPrimitive,
  CodeBlock,
  ContainerPrimitive,
  Primitive,
  ShapePrimitive,
  TextPrimitive,
} from "@engine/index";
import type { PrimitiveKind } from "./controller";

/** A light default color for newly added shapes/text, readable on the dark stage. */
const ADDED_FILL = { r: 90, g: 150, b: 240, a: 1 };

/**
 * Construct a new primitive of `kind` with display-friendly defaults.
 *
 * The returned primitive uses the engine's default base state; this factory
 * only sets the geometry/appearance that makes each kind visible and useful out
 * of the box (a label for text, a filled rectangle for shape, etc.).
 */
export function createPrimitive(kind: PrimitiveKind): Primitive {
  switch (kind) {
    case "text":
      return new TextPrimitive({ text: "Text", sizeUnits: 1, color: { r: 235, g: 235, b: 235, a: 1 } });
    case "shape":
      return new ShapePrimitive({
        shape: "rect",
        size: { width: 2, height: 1 },
        fill: { ...ADDED_FILL },
        stroke: null,
      });
    case "arrow":
      return new ArrowPrimitive({ fromOffset: { x: -1, y: 0 }, toOffset: { x: 1, y: 0 } });
    case "container":
      return new ContainerPrimitive();
    case "code":
      return new CodeBlock({ source: "// code", language: "c" });
  }
}

/**
 * A short, human-readable label for a primitive, used in the object list.
 * Text primitives show a snippet of their content; others show their kind.
 */
export function primitiveLabel(primitive: Primitive): string {
  if (primitive instanceof TextPrimitive) {
    const snippet = primitive.text.trim().slice(0, 16);
    return snippet.length > 0 ? `Text: ${snippet}` : "Text";
  }
  if (primitive instanceof ShapePrimitive) return `Shape (${primitive.shape})`;
  if (primitive instanceof ArrowPrimitive) return "Arrow";
  if (primitive instanceof CodeBlock) return `Code (${primitive.language})`;
  if (primitive instanceof ContainerPrimitive) return "Container";
  return primitive.type;
}
