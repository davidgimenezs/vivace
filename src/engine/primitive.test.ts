// Unit tests for the visual primitive hierarchy (task 6.1).
//
// Covers default state on construction (Requirement 6.6), logical-unit
// positioning (Requirement 6.3), and that each primitive expresses itself as
// the expected backend-agnostic draw commands (Requirement 6.1).

import { describe, expect, it } from "vitest";
import type { PrimitiveState } from "@core/index";
import {
  ArrowPrimitive,
  CodeBlock,
  ContainerPrimitive,
  Primitive,
  ShapePrimitive,
  TextPrimitive,
} from "./primitive";

/** A resolved base state matching a freshly added primitive's defaults. */
function defaultBase(): PrimitiveState {
  return { position: { x: 0, y: 0 }, opacity: 1, scale: 1, rotation: 0 };
}

describe("Primitive defaults (Req 6.6)", () => {
  it("initializes new primitives at origin, opacity 1, scale 1, rotation 0", () => {
    const primitives: Primitive[] = [
      new TextPrimitive({ text: "hi" }),
      new ShapePrimitive({ shape: "rect" }),
      new ArrowPrimitive(),
      new ContainerPrimitive(),
      new CodeBlock(),
    ];
    for (const p of primitives) {
      expect(p.position).toEqual({ x: 0, y: 0 });
      expect(p.opacity).toBe(1.0);
      expect(p.scale).toBe(1.0);
      expect(p.rotation).toBe(0.0);
    }
  });

  it("assigns a unique id and a type discriminator", () => {
    const a = new TextPrimitive({ text: "a" });
    const b = new TextPrimitive({ text: "b" });
    expect(a.id).not.toBe(b.id);
    expect(a.type).toBe("text");
    expect(new ShapePrimitive({ shape: "rect" }).type).toBe("shape");
    expect(new ArrowPrimitive().type).toBe("arrow");
    expect(new ContainerPrimitive().type).toBe("container");
    expect(new CodeBlock().type).toBe("code");
  });

  it("honors explicitly provided state", () => {
    const p = new TextPrimitive({
      text: "x",
      position: { x: 2, y: -3 },
      opacity: 0.5,
      scale: 2,
      rotation: 90,
    });
    expect(p.state()).toEqual({ position: { x: 2, y: -3 }, opacity: 0.5, scale: 2, rotation: 90 });
  });
});

describe("TextPrimitive.toDrawCommands", () => {
  it("emits a centered text command at the resolved position", () => {
    const text = new TextPrimitive({ text: "hello", sizeUnits: 0.5, fontFamily: "mono" });
    const cmds = text.toDrawCommands(defaultBase());
    expect(cmds).toHaveLength(1);
    const cmd = cmds[0];
    expect(cmd.kind).toBe("text");
    if (cmd.kind === "text") {
      expect(cmd.text).toBe("hello");
      expect(cmd.pos).toEqual({ x: 0, y: 0 });
      expect(cmd.sizeUnits).toBe(0.5);
      expect(cmd.align).toBe("center");
      expect(cmd.fontFamily).toBe("mono");
    }
  });

  it("bakes opacity into the color alpha and scales the size", () => {
    const text = new TextPrimitive({ text: "x", sizeUnits: 1, color: { r: 10, g: 20, b: 30, a: 1 } });
    const cmd = text.toDrawCommands({ position: { x: 1, y: 2 }, opacity: 0.5, scale: 2, rotation: 0 })[0];
    if (cmd.kind === "text") {
      expect(cmd.color.a).toBeCloseTo(0.5);
      expect(cmd.sizeUnits).toBe(2);
      expect(cmd.pos).toEqual({ x: 1, y: 2 });
    }
  });
});

describe("ShapePrimitive.toDrawCommands", () => {
  it("emits a rect command for rect shapes", () => {
    const shape = new ShapePrimitive({ shape: "rect", size: { width: 4, height: 2 }, fill: { r: 1, g: 2, b: 3, a: 1 } });
    const cmd = shape.toDrawCommands(defaultBase())[0];
    expect(cmd.kind).toBe("rect");
    if (cmd.kind === "rect") {
      expect(cmd.widthUnits).toBe(4);
      expect(cmd.heightUnits).toBe(2);
      expect(cmd.rotationDeg).toBe(0);
      expect(cmd.fill).toEqual({ r: 1, g: 2, b: 3, a: 1 });
    }
  });

  it("emits an ellipse command with half-extent radii for ellipse shapes", () => {
    const shape = new ShapePrimitive({ shape: "ellipse", size: { width: 4, height: 2 } });
    const cmd = shape.toDrawCommands(defaultBase())[0];
    expect(cmd.kind).toBe("ellipse");
    if (cmd.kind === "ellipse") {
      expect(cmd.rxUnits).toBe(2);
      expect(cmd.ryUnits).toBe(1);
    }
  });

  it("carries rotation into the rect command", () => {
    const shape = new ShapePrimitive({ shape: "rect" });
    const cmd = shape.toDrawCommands({ position: { x: 0, y: 0 }, opacity: 1, scale: 1, rotation: 45 })[0];
    if (cmd.kind === "rect") {
      expect(cmd.rotationDeg).toBe(45);
    }
  });
});

describe("ArrowPrimitive.toDrawCommands", () => {
  it("emits an arrow command resolving offsets against the position", () => {
    const arrow = new ArrowPrimitive({ fromOffset: { x: 0, y: 0 }, toOffset: { x: 2, y: 0 } });
    const cmd = arrow.toDrawCommands({ position: { x: 1, y: 1 }, opacity: 1, scale: 1, rotation: 0 })[0];
    expect(cmd.kind).toBe("arrow");
    if (cmd.kind === "arrow") {
      expect(cmd.from).toEqual({ x: 1, y: 1 });
      expect(cmd.to.x).toBeCloseTo(3);
      expect(cmd.to.y).toBeCloseTo(1);
    }
  });

  it("rotates offsets by the resolved rotation", () => {
    const arrow = new ArrowPrimitive({ fromOffset: { x: 0, y: 0 }, toOffset: { x: 1, y: 0 } });
    const cmd = arrow.toDrawCommands({ position: { x: 0, y: 0 }, opacity: 1, scale: 1, rotation: 90 })[0];
    if (cmd.kind === "arrow") {
      expect(cmd.to.x).toBeCloseTo(0);
      expect(cmd.to.y).toBeCloseTo(1);
    }
  });
});

describe("ContainerPrimitive.toDrawCommands", () => {
  it("composes child draw commands", () => {
    const container = new ContainerPrimitive({
      children: [
        new TextPrimitive({ text: "a", position: { x: 1, y: 0 } }),
        new ShapePrimitive({ shape: "rect", position: { x: -1, y: 0 } }),
      ],
    });
    const cmds = container.toDrawCommands(defaultBase());
    expect(cmds.map((c) => c.kind)).toEqual(["text", "rect"]);
  });

  it("folds its own opacity into child commands", () => {
    const container = new ContainerPrimitive({
      children: [new TextPrimitive({ text: "a", color: { r: 0, g: 0, b: 0, a: 1 } })],
    });
    const cmd = container.toDrawCommands({ position: { x: 0, y: 0 }, opacity: 0.5, scale: 1, rotation: 0 })[0];
    if (cmd.kind === "text") {
      expect(cmd.color.a).toBeCloseTo(0.5);
    }
  });

  it("emits nothing for an empty container", () => {
    expect(new ContainerPrimitive().toDrawCommands(defaultBase())).toEqual([]);
  });
});

describe("CodeBlock", () => {
  it("stores source and language and emits a text command per token", () => {
    const code = new CodeBlock({ source: "int x = 1;", language: "c" });
    expect(code.source).toBe("int x = 1;");
    expect(code.language).toBe("c");
    const cmds = code.toDrawCommands(defaultBase());
    expect(cmds.length).toBeGreaterThan(0);
    expect(cmds.every((c) => c.kind === "text")).toBe(true);
  });

  it("defaults to empty source and python language with no draw commands", () => {
    const code = new CodeBlock();
    expect(code.source).toBe("");
    expect(code.language).toBe("python");
    expect(code.toDrawCommands(defaultBase())).toEqual([]);
  });
});
