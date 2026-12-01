import { describe, it, expect } from "vitest";
import {
  ArrowPrimitive,
  CodeBlock,
  ContainerPrimitive,
  ShapePrimitive,
  TextPrimitive,
} from "@engine/index";
import { hitTest, logicalBounds, PICK_TOLERANCE } from "./hit-test";

// Pure unit tests for the hit-test geometry (no DOM). They exercise the per-kind
// bounding boxes, the topmost (last-drawn) resolution for overlapping nodes,
// arrow line pickability, nested-container leaf resolution, and the
// logicalBounds helper the highlight overlay reuses.

/** A scene root holding the given children, in draw order. */
function makeRoot(...children: import("@engine/index").Primitive[]): ContainerPrimitive {
  return new ContainerPrimitive({ children });
}

describe("hitTest — basic per-kind picking", () => {
  it("selects a text primitive when the click lands on it", () => {
    const text = new TextPrimitive({ text: "Hello", sizeUnits: 1 });
    const scene = makeRoot(text);
    // Centered on origin; width ≈ 5 * 1 * 0.6 = 3, height ≈ 1.
    expect(hitTest(scene, { x: 0, y: 0 })).toBe(text);
    expect(hitTest(scene, { x: 1.4, y: 0.4 })).toBe(text);
  });

  it("selects a shape when the click lands inside its box", () => {
    const shape = new ShapePrimitive({ shape: "rect", size: { width: 2, height: 1 } });
    const scene = makeRoot(shape);
    expect(hitTest(scene, { x: 0.9, y: 0.4 })).toBe(shape);
    expect(hitTest(scene, { x: -0.9, y: -0.4 })).toBe(shape);
  });

  it("returns null when clicking empty space", () => {
    const shape = new ShapePrimitive({ shape: "rect", size: { width: 1, height: 1 } });
    const scene = makeRoot(shape);
    expect(hitTest(scene, { x: 5, y: 5 })).toBeNull();
  });

  it("returns null for an empty scene", () => {
    expect(hitTest(makeRoot(), { x: 0, y: 0 })).toBeNull();
  });

  it("keeps an empty-text primitive selectable via its minimum box", () => {
    const text = new TextPrimitive({ text: "", sizeUnits: 1 });
    const scene = makeRoot(text);
    expect(hitTest(scene, { x: 0, y: 0 })).toBe(text);
  });
});

describe("hitTest — topmost (last-drawn) resolution", () => {
  it("returns the later sibling when two primitives overlap", () => {
    const back = new ShapePrimitive({ shape: "rect", size: { width: 2, height: 2 } });
    const front = new ShapePrimitive({ shape: "rect", size: { width: 2, height: 2 } });
    const scene = makeRoot(back, front);
    // Both cover the origin; the later-drawn `front` wins.
    expect(hitTest(scene, { x: 0, y: 0 })).toBe(front);
  });

  it("returns a deeper container's leaf over an earlier top-level sibling", () => {
    const back = new ShapePrimitive({ shape: "rect", size: { width: 4, height: 4 } });
    const leaf = new ShapePrimitive({ shape: "rect", size: { width: 1, height: 1 } });
    const group = new ContainerPrimitive({ children: [leaf] });
    const scene = makeRoot(back, group);
    expect(hitTest(scene, { x: 0, y: 0 })).toBe(leaf);
  });
});

describe("hitTest — arrow line pickability", () => {
  it("picks the arrow near its line within the pick tolerance", () => {
    const arrow = new ArrowPrimitive({ fromOffset: { x: -2, y: 0 }, toOffset: { x: 2, y: 0 } });
    const scene = makeRoot(arrow);
    // On the line.
    expect(hitTest(scene, { x: 0, y: 0 })).toBe(arrow);
    // Just off the thin line but within the tolerance band.
    expect(hitTest(scene, { x: 0, y: PICK_TOLERANCE / 2 })).toBe(arrow);
  });

  it("does not pick the arrow far from its line", () => {
    const arrow = new ArrowPrimitive({ fromOffset: { x: -2, y: 0 }, toOffset: { x: 2, y: 0 } });
    const scene = makeRoot(arrow);
    expect(hitTest(scene, { x: 0, y: 2 })).toBeNull();
  });
});

describe("hitTest — containers", () => {
  it("never returns a container itself, only the leaf under the cursor", () => {
    const leaf = new TextPrimitive({ text: "x", sizeUnits: 1 });
    const group = new ContainerPrimitive({ children: [leaf] });
    const scene = makeRoot(group);
    const hit = hitTest(scene, { x: 0, y: 0 });
    expect(hit).toBe(leaf);
    expect(hit).not.toBe(group);
  });

  it("resolves leaves nested several containers deep", () => {
    const leaf = new ShapePrimitive({ shape: "rect", size: { width: 1, height: 1 } });
    const inner = new ContainerPrimitive({ children: [leaf] });
    const outer = new ContainerPrimitive({ children: [inner] });
    const scene = makeRoot(outer);
    expect(hitTest(scene, { x: 0, y: 0 })).toBe(leaf);
  });
});

describe("hitTest — transforms", () => {
  it("accounts for the primitive's position", () => {
    const shape = new ShapePrimitive({ shape: "rect", size: { width: 1, height: 1 } });
    shape.position = { x: 3, y: -2 };
    const scene = makeRoot(shape);
    expect(hitTest(scene, { x: 3, y: -2 })).toBe(shape);
    expect(hitTest(scene, { x: 0, y: 0 })).toBeNull();
  });

  it("accounts for scale by enlarging the hit box", () => {
    const shape = new ShapePrimitive({ shape: "rect", size: { width: 1, height: 1 } });
    shape.scale = 4;
    const scene = makeRoot(shape);
    // Outside the unscaled 1x1 box but inside the 4x4 scaled box.
    expect(hitTest(scene, { x: 1.5, y: 1.5 })).toBe(shape);
  });

  it("rotates the click into local space for a rotated shape", () => {
    const shape = new ShapePrimitive({ shape: "rect", size: { width: 4, height: 1 } });
    shape.rotation = 90;
    const scene = makeRoot(shape);
    // After a 90° rotation the long axis runs along y, so a point at (0, 1.5)
    // is inside while (1.5, 0) is outside.
    expect(hitTest(scene, { x: 0, y: 1.5 })).toBe(shape);
    expect(hitTest(scene, { x: 1.5, y: 0 })).toBeNull();
  });
});

describe("logicalBounds", () => {
  it("returns a centered box for a shape including the pick tolerance", () => {
    const shape = new ShapePrimitive({ shape: "rect", size: { width: 2, height: 1 } });
    const bounds = logicalBounds(shape);
    expect(bounds).not.toBeNull();
    expect(bounds!.minX).toBeCloseTo(-1 - PICK_TOLERANCE);
    expect(bounds!.maxX).toBeCloseTo(1 + PICK_TOLERANCE);
    expect(bounds!.minY).toBeCloseTo(-0.5 - PICK_TOLERANCE);
    expect(bounds!.maxY).toBeCloseTo(0.5 + PICK_TOLERANCE);
  });

  it("anchors a code block's box at its position, growing down and right", () => {
    const code = new CodeBlock({ source: "ab\ncd", language: "text" });
    const bounds = logicalBounds(code);
    expect(bounds).not.toBeNull();
    // Anchored at position (0,0): right (+x) and downward (-y).
    expect(bounds!.maxY).toBeCloseTo(0 + PICK_TOLERANCE);
    expect(bounds!.minY).toBeLessThan(0);
    expect(bounds!.minX).toBeCloseTo(0 - PICK_TOLERANCE);
    expect(bounds!.maxX).toBeGreaterThan(0);
  });

  it("returns null for a container (no own geometry)", () => {
    expect(logicalBounds(new ContainerPrimitive())).toBeNull();
  });
});
