// Unit tests for the Scene Engine's object management and format selection
// (task 6.2).
//
// Covers adding/removing/finding primitives in the scene tree (Requirements
// 6.2, 6.7) and selecting/inspecting the active output format with its derived
// layout mode and safe zone (Requirements 5.2, 5.7).

import { describe, expect, it } from "vitest";
import { isErr, isOk } from "@core/index";
import { BUILTIN_FORMATS, DEFAULT_FORMAT_ID } from "./format";
import {
  ArrowPrimitive,
  CodeBlock,
  ContainerPrimitive,
  ShapePrimitive,
  TextPrimitive,
} from "./primitive";
import { SceneEngine } from "./scene-engine";describe("SceneEngine primitive management (Req 6.2, 6.7)", () => {
  it("adds a primitive to the scene root when parentId is null", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    expect(engine.getScene().root.children).toContain(text);
    expect(engine.getPrimitive(text.id)).toBe(text);
  });

  it("adds a primitive into a named container", () => {
    const engine = new SceneEngine();
    const group = new ContainerPrimitive();
    engine.addPrimitive(null, group);
    const child = new ShapePrimitive({ shape: "rect" });
    engine.addPrimitive(group.id, child);
    expect(group.children).toContain(child);
    expect(engine.getPrimitive(child.id)).toBe(child);
  });

  it("finds primitives nested at any depth", () => {
    const engine = new SceneEngine();
    const outer = new ContainerPrimitive();
    const inner = new ContainerPrimitive();
    const leaf = new TextPrimitive({ text: "deep" });
    engine.addPrimitive(null, outer);
    engine.addPrimitive(outer.id, inner);
    engine.addPrimitive(inner.id, leaf);
    expect(engine.getPrimitive(leaf.id)).toBe(leaf);
  });

  it("returns undefined for an unknown id", () => {
    const engine = new SceneEngine();
    expect(engine.getPrimitive("missing")).toBeUndefined();
  });

  it("removes a primitive so it is no longer found", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "bye" });
    engine.addPrimitive(null, text);
    engine.removePrimitive(text.id);
    expect(engine.getPrimitive(text.id)).toBeUndefined();
    expect(engine.getScene().root.children).not.toContain(text);
  });

  it("removes a nested primitive without disturbing siblings", () => {
    const engine = new SceneEngine();
    const group = new ContainerPrimitive();
    const keep = new TextPrimitive({ text: "keep" });
    const drop = new ShapePrimitive({ shape: "ellipse" });
    engine.addPrimitive(null, group);
    engine.addPrimitive(group.id, keep);
    engine.addPrimitive(group.id, drop);
    engine.removePrimitive(drop.id);
    expect(engine.getPrimitive(drop.id)).toBeUndefined();
    expect(engine.getPrimitive(keep.id)).toBe(keep);
  });

  it("treats removing an unknown id as a no-op", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "a" });
    engine.addPrimitive(null, text);
    engine.removePrimitive("missing");
    expect(engine.getPrimitive(text.id)).toBe(text);
  });

  it("throws when adding to a non-existent parent", () => {
    const engine = new SceneEngine();
    expect(() => engine.addPrimitive("missing", new TextPrimitive({ text: "x" }))).toThrow();
  });

  it("throws when adding to a non-container parent", () => {
    const engine = new SceneEngine();
    const leaf = new TextPrimitive({ text: "leaf" });
    engine.addPrimitive(null, leaf);
    expect(() => engine.addPrimitive(leaf.id, new TextPrimitive({ text: "x" }))).toThrow();
  });
});

describe("SceneEngine format selection (Req 5.2, 5.6, 5.7)", () => {
  it("defaults to the youtube_hd format", () => {
    const engine = new SceneEngine();
    expect(engine.getScene().activeFormatId).toBe(DEFAULT_FORMAT_ID);
    expect(engine.activeFormat().id).toBe("youtube_hd");
    expect(engine.activeFormat()).toEqual({ id: "youtube_hd", width: 1920, height: 1080, fps: 60 });
  });

  it("accepts each defined built-in format id", () => {
    for (const fmt of BUILTIN_FORMATS) {
      const engine = new SceneEngine();
      const result = engine.setActiveFormat(fmt.id);
      expect(isOk(result)).toBe(true);
      expect(engine.activeFormat().id).toBe(fmt.id);
    }
  });

  it("rejects an undefined format id, leaves the active format unchanged, and lists available ids", () => {
    const engine = new SceneEngine();
    const result = engine.setActiveFormat("does_not_exist");
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.format.undefined");
      expect(result.error.params?.formatId).toBe("does_not_exist");
      const available = result.error.params?.availableIds ?? "";
      for (const fmt of BUILTIN_FORMATS) {
        expect(available).toContain(fmt.id);
      }
    }
    // Active format unchanged (Req 5.7).
    expect(engine.activeFormat().id).toBe(DEFAULT_FORMAT_ID);
  });

  it("preserves a previously selected format when a later selection is rejected", () => {
    const engine = new SceneEngine();
    expect(isOk(engine.setActiveFormat("vertical_hd"))).toBe(true);
    expect(isErr(engine.setActiveFormat("bogus"))).toBe(true);
    expect(engine.activeFormat().id).toBe("vertical_hd");
  });
});

describe("SceneEngine layout mode and safe zone (Req 5.3, 5.4, 5.5)", () => {
  it("derives horizontal layout for landscape and square formats", () => {
    const engine = new SceneEngine();
    expect(engine.layoutMode()).toBe("horizontal"); // youtube_hd default
    engine.setActiveFormat("square_hd");
    expect(engine.layoutMode()).toBe("horizontal");
  });

  it("derives vertical layout for a vertical format", () => {
    const engine = new SceneEngine();
    engine.setActiveFormat("vertical_hd");
    expect(engine.layoutMode()).toBe("vertical");
  });

  it("exposes the central 80% safe zone of the active format", () => {
    const engine = new SceneEngine();
    expect(engine.safeZone()).toEqual({ x: 192, y: 108, width: 1536, height: 864 });
    engine.setActiveFormat("vertical_hd");
    expect(engine.safeZone()).toEqual({ x: 108, y: 192, width: 864, height: 1536 });
  });
});

describe("SceneEngine setOpacity (Req 6.5, 6.8)", () => {
  it("sets a valid opacity within [0, 1]", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    const result = engine.setOpacity(text.id, 0.25);
    expect(isOk(result)).toBe(true);
    expect(text.opacity).toBe(0.25);
  });

  it("accepts the inclusive bounds 0.0 and 1.0", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    expect(isOk(engine.setOpacity(text.id, 0.0))).toBe(true);
    expect(text.opacity).toBe(0.0);
    expect(isOk(engine.setOpacity(text.id, 1.0))).toBe(true);
    expect(text.opacity).toBe(1.0);
  });

  it("rejects out-of-range opacity and retains the previous value", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi", opacity: 0.5 });
    engine.addPrimitive(null, text);
    for (const bad of [-0.1, 1.1, Number.NaN]) {
      const result = engine.setOpacity(text.id, bad);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error.key).toBe("error.attribute.invalid");
        expect(result.error.params?.attribute).toBe("opacity");
        expect(result.error.params?.value).toBe(String(bad));
      }
      expect(text.opacity).toBe(0.5);
    }
  });

  it("rejects setting opacity on an unknown id", () => {
    const engine = new SceneEngine();
    const result = engine.setOpacity("missing", 0.5);
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.attribute.invalid");
      expect(result.error.params?.attribute).toBe("opacity");
    }
  });
});

describe("SceneEngine setScale (Req 6.5, 6.8)", () => {
  it("sets a valid scale within (0, 1000]", () => {
    const engine = new SceneEngine();
    const shape = new ShapePrimitive({ shape: "rect" });
    engine.addPrimitive(null, shape);
    const result = engine.setScale(shape.id, 2.5);
    expect(isOk(result)).toBe(true);
    expect(shape.scale).toBe(2.5);
  });

  it("accepts the inclusive upper bound 1000.0", () => {
    const engine = new SceneEngine();
    const shape = new ShapePrimitive({ shape: "rect" });
    engine.addPrimitive(null, shape);
    expect(isOk(engine.setScale(shape.id, 1000.0))).toBe(true);
    expect(shape.scale).toBe(1000.0);
  });

  it("rejects scale at or below 0.0, above 1000.0, or NaN, retaining the previous value", () => {
    const engine = new SceneEngine();
    const shape = new ShapePrimitive({ shape: "rect", scale: 3 });
    engine.addPrimitive(null, shape);
    for (const bad of [0.0, -1.0, 1000.1, Number.NaN]) {
      const result = engine.setScale(shape.id, bad);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error.key).toBe("error.attribute.invalid");
        expect(result.error.params?.attribute).toBe("scale");
        expect(result.error.params?.value).toBe(String(bad));
      }
      expect(shape.scale).toBe(3);
    }
  });

  it("rejects setting scale on an unknown id", () => {
    const engine = new SceneEngine();
    const result = engine.setScale("missing", 2);
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.params?.attribute).toBe("scale");
    }
  });
});

describe("SceneEngine setRotation (Req 6.5)", () => {
  it("stores rotation already within [0, 360) unchanged", () => {
    const engine = new SceneEngine();
    const shape = new ShapePrimitive({ shape: "rect" });
    engine.addPrimitive(null, shape);
    engine.setRotation(shape.id, 90);
    expect(shape.rotation).toBe(90);
  });

  it("normalizes negative and over-360 angles into [0, 360)", () => {
    const engine = new SceneEngine();
    const shape = new ShapePrimitive({ shape: "rect" });
    engine.addPrimitive(null, shape);
    engine.setRotation(shape.id, -90);
    expect(shape.rotation).toBe(270);
    engine.setRotation(shape.id, 450);
    expect(shape.rotation).toBe(90);
    engine.setRotation(shape.id, 360);
    expect(shape.rotation).toBe(0);
    engine.setRotation(shape.id, 720);
    expect(shape.rotation).toBe(0);
  });

  it("ignores non-finite angles and unknown ids", () => {
    const engine = new SceneEngine();
    const shape = new ShapePrimitive({ shape: "rect", rotation: 45 });
    engine.addPrimitive(null, shape);
    engine.setRotation(shape.id, Number.NaN);
    expect(shape.rotation).toBe(45);
    engine.setRotation(shape.id, Number.POSITIVE_INFINITY);
    expect(shape.rotation).toBe(45);
    expect(() => engine.setRotation("missing", 90)).not.toThrow();
  });
});

describe("SceneEngine movePrimitive (Req 6.4)", () => {
  it("moves a non-container primitive to the given position", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi", position: { x: 1, y: 1 } });
    engine.addPrimitive(null, text);
    engine.movePrimitive(text.id, { x: 5, y: -2 });
    expect(text.position).toEqual({ x: 5, y: -2 });
  });

  it("translates every descendant by the same delta, preserving child offsets", () => {
    const engine = new SceneEngine();
    const group = new ContainerPrimitive({ position: { x: 1, y: 1 } });
    const childA = new TextPrimitive({ text: "a", position: { x: 2, y: 3 } });
    const childB = new ShapePrimitive({ shape: "rect", position: { x: -1, y: 0 } });
    engine.addPrimitive(null, group);
    engine.addPrimitive(group.id, childA);
    engine.addPrimitive(group.id, childB);

    // Offsets before the move.
    const offsetA = { x: childA.position.x - group.position.x, y: childA.position.y - group.position.y };
    const offsetB = { x: childB.position.x - group.position.x, y: childB.position.y - group.position.y };

    engine.movePrimitive(group.id, { x: 10, y: -4 });

    expect(group.position).toEqual({ x: 10, y: -4 });
    // Each child's offset relative to the container is unchanged.
    expect({ x: childA.position.x - group.position.x, y: childA.position.y - group.position.y }).toEqual(offsetA);
    expect({ x: childB.position.x - group.position.x, y: childB.position.y - group.position.y }).toEqual(offsetB);
    // Concretely, children moved by the same delta (+9, -5).
    expect(childA.position).toEqual({ x: 11, y: -2 });
    expect(childB.position).toEqual({ x: 8, y: -5 });
  });

  it("translates nested descendants recursively", () => {
    const engine = new SceneEngine();
    const outer = new ContainerPrimitive({ position: { x: 0, y: 0 } });
    const inner = new ContainerPrimitive({ position: { x: 2, y: 2 } });
    const leaf = new TextPrimitive({ text: "deep", position: { x: 3, y: 5 } });
    engine.addPrimitive(null, outer);
    engine.addPrimitive(outer.id, inner);
    engine.addPrimitive(inner.id, leaf);

    engine.movePrimitive(outer.id, { x: 1, y: -1 });

    // Delta is (+1, -1); applies to every descendant.
    expect(outer.position).toEqual({ x: 1, y: -1 });
    expect(inner.position).toEqual({ x: 3, y: 1 });
    expect(leaf.position).toEqual({ x: 4, y: 4 });
  });

  it("treats moving an unknown id as a no-op", () => {
    const engine = new SceneEngine();
    expect(() => engine.movePrimitive("missing", { x: 1, y: 1 })).not.toThrow();
  });
});

describe("SceneEngine stateAt (Req 8.6, 8.7)", () => {
  /** A linear fadeIn on `targetId` for the given start/duration window. */
  function fadeIn(targetId: string): { kind: "fadeIn"; targetId: string; easing: "linear" } {
    return { kind: "fadeIn", targetId, easing: "linear" };
  }

  /** Read the (single) text command's alpha for a text primitive's resolved frame. */
  function textAlpha(commands: ReturnType<SceneEngine["stateAt"]>): number {
    if (isErr(commands)) {
      throw new Error("expected ok display list");
    }
    const cmd = commands.value.find((c) => c.kind === "text");
    if (cmd === undefined || cmd.kind !== "text") {
      throw new Error("expected a text command");
    }
    return cmd.color.a;
  }

  it("rejects a negative query time with a localized out-of-range error", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    const result = engine.stateAt(-0.5);
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.timeline.queryOutOfRange");
      expect(result.error.params?.time).toBe("-0.5");
      expect(result.error.params?.duration).toBe("2");
    }
  });

  it("rejects a query time beyond the total duration with a localized error", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    const result = engine.stateAt(2.0001);
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.timeline.queryOutOfRange");
    }
  });

  it("accepts the inclusive boundaries t = 0 and t = totalDuration", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    expect(isOk(engine.stateAt(0))).toBe(true);
    expect(isOk(engine.stateAt(2))).toBe(true);
  });

  it("accepts t = 0 on an empty timeline (totalDuration 0) and emits no commands", () => {
    const engine = new SceneEngine();
    const result = engine.stateAt(0);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toEqual([]);
    }
  });

  it("applies an animation at its start time to its start values (alpha = 0)", () => {
    // fadeIn opacity goes 0 -> base.opacity; at t = startTime the resolved
    // opacity is the start value 0.
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    expect(textAlpha(engine.stateAt(0))).toBeCloseTo(0, 10);
  });

  it("interpolates an animation within its window using normalized progress", () => {
    // Linear fadeIn from 0 to base.opacity (1.0): at the midpoint alpha = 0.5.
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    expect(textAlpha(engine.stateAt(1))).toBeCloseTo(0.5, 10);
  });

  it("applies a completed animation (t past its end) to its final values", () => {
    // After the fadeIn ends, opacity is at the target (base) value 1.0. A second
    // scheduled entry extends totalDuration so t = 2.5 (past the first end) is
    // in range.
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    const other = new TextPrimitive({ text: "bye" });
    engine.addPrimitive(null, text);
    engine.addPrimitive(null, other);
    engine.play(fadeIn(text.id), 2); // text fade: [0, 2]
    engine.play(fadeIn(other.id), 2); // other fade: [2, 4], extends duration to 4

    const result = engine.stateAt(2.5);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      // The first (completed) fadeIn left text at its target opacity 1.0.
      const cmd = result.value.find((c) => c.kind === "text" && c.text === "hi");
      expect(cmd?.kind === "text" ? cmd.color.a : undefined).toBeCloseTo(1.0, 10);
    }
  });

  it("leaves a primitive unaffected before its animation's start time", () => {
    // A wait pushes the move's start to t = 1. At t = 0.5 the primitive is
    // still at its authored base position (the move has not started).
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi", position: { x: 4, y: 0 } });
    engine.addPrimitive(null, text);
    engine.wait(1);
    engine.play(
      { kind: "move", targetId: text.id, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, easing: "linear" },
      2,
    );

    const result = engine.stateAt(0.5);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      const cmd = result.value.find((c) => c.kind === "text");
      // Unaffected: the authored base position is preserved (x = 4), not the
      // move's start value (x = 0).
      expect(cmd?.kind === "text" ? cmd.pos.x : undefined).toBeCloseTo(4, 10);
    }
  });

  it("is deterministic and history-independent across repeated queries", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    // Querying out of order and repeatedly yields identical results for the
    // same t (Req 9.5): restart-from-base makes evaluation pure in t.
    const a = textAlpha(engine.stateAt(1));
    engine.stateAt(0);
    engine.stateAt(2);
    const b = textAlpha(engine.stateAt(1));
    expect(b).toBe(a);
  });

  it("ignores entries targeting a primitive absent from the tree", () => {
    const engine = new SceneEngine();
    engine.play(fadeIn("ghost"), 2);
    const result = engine.stateAt(1);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toEqual([]);
    }
  });
});

describe("SceneEngine setText (Req 6.5, 6.8)", () => {
  it("updates a TextPrimitive's text in place and retains the same instance", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "before" });
    engine.addPrimitive(null, text);

    const result = engine.setText(text.id, "after");

    expect(isOk(result)).toBe(true);
    expect(text.text).toBe("after");
    // Same instance/id retained and findable.
    expect(engine.getPrimitive(text.id)).toBe(text);
  });

  it("replaces a CodeBlock with a re-tokenized block of the same id, new source, and preserved transform", () => {
    const engine = new SceneEngine();
    const block = new CodeBlock({
      source: "x = 1",
      language: "python",
      position: { x: 3, y: -2 },
      opacity: 0.5,
      scale: 2,
      rotation: 90,
    });
    engine.addPrimitive(null, block);

    const result = engine.setText(block.id, "y = 2\nz = 3");

    expect(isOk(result)).toBe(true);
    const replaced = engine.getPrimitive(block.id);
    // A new instance now lives at the same id.
    expect(replaced).not.toBe(block);
    expect(replaced).toBeInstanceOf(CodeBlock);
    if (replaced instanceof CodeBlock) {
      expect(replaced.id).toBe(block.id);
      expect(replaced.source).toBe("y = 2\nz = 3");
      // Re-tokenized: the new source has two addressable lines.
      expect(replaced.lineCount()).toBe(2);
      // Transform fields preserved across the rebuild.
      expect(replaced.position).toEqual({ x: 3, y: -2 });
      expect(replaced.opacity).toBe(0.5);
      expect(replaced.scale).toBe(2);
      expect(replaced.rotation).toBe(90);
    }
    // The new block sits directly under the scene root.
    expect(engine.getScene().root.children).toContain(replaced);
    expect(engine.getScene().root.children).not.toContain(block);
  });

  it("replaces a CodeBlock nested inside a container at the same tree position", () => {
    const engine = new SceneEngine();
    const group = new ContainerPrimitive();
    const before = new TextPrimitive({ text: "before" });
    const block = new CodeBlock({ source: "a = 1", language: "python" });
    const after = new TextPrimitive({ text: "after" });
    engine.addPrimitive(null, group);
    engine.addPrimitive(group.id, before);
    engine.addPrimitive(group.id, block);
    engine.addPrimitive(group.id, after);

    const originalIndex = group.children.indexOf(block);
    const result = engine.setText(block.id, "b = 2");

    expect(isOk(result)).toBe(true);
    const replaced = engine.getPrimitive(block.id);
    expect(replaced).toBeInstanceOf(CodeBlock);
    if (replaced instanceof CodeBlock) {
      expect(replaced.source).toBe("b = 2");
    }
    // Replaced in the nested container at the same index, siblings undisturbed.
    expect(group.children.indexOf(replaced as never)).toBe(originalIndex);
    expect(group.children[0]).toBe(before);
    expect(group.children[2]).toBe(after);
    expect(group.children).not.toContain(block);
  });

  it("rejects a ShapePrimitive and mutates nothing", () => {
    const engine = new SceneEngine();
    const shape = new ShapePrimitive({ shape: "rect" });
    engine.addPrimitive(null, shape);

    const result = engine.setText(shape.id, "nope");

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.attribute.invalid");
      expect(result.error.params?.attribute).toBe("text");
      expect(result.error.params?.value).toBe("nope");
    }
    // Unchanged instance retained.
    expect(engine.getPrimitive(shape.id)).toBe(shape);
  });

  it("rejects an ArrowPrimitive", () => {
    const engine = new SceneEngine();
    const arrow = new ArrowPrimitive();
    engine.addPrimitive(null, arrow);

    const result = engine.setText(arrow.id, "nope");

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.attribute.invalid");
      expect(result.error.params?.attribute).toBe("text");
    }
    expect(engine.getPrimitive(arrow.id)).toBe(arrow);
  });

  it("rejects a ContainerPrimitive", () => {
    const engine = new SceneEngine();
    const group = new ContainerPrimitive();
    engine.addPrimitive(null, group);

    const result = engine.setText(group.id, "nope");

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.attribute.invalid");
      expect(result.error.params?.attribute).toBe("text");
    }
    expect(engine.getPrimitive(group.id)).toBe(group);
  });

  it("rejects an unknown id with the same localized error", () => {
    const engine = new SceneEngine();
    const result = engine.setText("missing", "nope");

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.attribute.invalid");
      expect(result.error.params?.attribute).toBe("text");
      expect(result.error.params?.value).toBe("nope");
    }
  });
});

describe("SceneEngine setText", () => {
  it("updates the text of a TextPrimitive in place and returns ok", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "before" });
    engine.addPrimitive(null, text);

    const result = engine.setText(text.id, "after");
    expect(isOk(result)).toBe(true);
    expect(text.text).toBe("after");
    // The same instance is retained in the tree.
    expect(engine.getPrimitive(text.id)).toBe(text);
  });

  it("allows setting an empty string on a TextPrimitive", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "non-empty" });
    engine.addPrimitive(null, text);

    expect(isOk(engine.setText(text.id, ""))).toBe(true);
    expect(text.text).toBe("");
  });

  it("is a non-destructive no-op on a non-text primitive (ShapePrimitive)", () => {
    const engine = new SceneEngine();
    const shape = new ShapePrimitive({ shape: "rect" });
    engine.addPrimitive(null, shape);

    const result = engine.setText(shape.id, "ignored");
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.attribute.invalid");
      expect(result.error.params?.attribute).toBe("text");
    }
    // The shape is untouched and still findable.
    expect(engine.getPrimitive(shape.id)).toBe(shape);
  });

  it("is a non-destructive no-op for an unknown id", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "keep" });
    engine.addPrimitive(null, text);

    const result = engine.setText("missing", "ignored");
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.attribute.invalid");
      expect(result.error.params?.attribute).toBe("text");
    }
    // The existing text primitive is unchanged.
    expect(text.text).toBe("keep");
  });
});

describe("SceneEngine resolvedStatesAt (Req 8.6, 8.7)", () => {
  /** A linear fadeIn on `targetId`. */
  function fadeIn(targetId: string): { kind: "fadeIn"; targetId: string; easing: "linear" } {
    return { kind: "fadeIn", targetId, easing: "linear" };
  }

  it("rejects a negative query time with the same localized out-of-range error as stateAt", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    const result = engine.resolvedStatesAt(-0.5);
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.timeline.queryOutOfRange");
      expect(result.error.params?.time).toBe("-0.5");
      expect(result.error.params?.duration).toBe("2");
    }
  });

  it("rejects a query time beyond the total duration with the out-of-range error", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    const result = engine.resolvedStatesAt(2.0001);
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.timeline.queryOutOfRange");
    }
  });

  it("resolves a fadeIn target's opacity to 0.5 at the midpoint, matching what stateAt reflects", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    engine.addPrimitive(null, text);
    engine.play(fadeIn(text.id), 2);

    // resolvedStatesAt exposes the resolved per-primitive state directly.
    const states = engine.resolvedStatesAt(1);
    expect(isOk(states)).toBe(true);
    if (!isOk(states)) {
      return;
    }
    const resolved = states.value.get(text.id);
    expect(resolved).toBeDefined();
    expect(resolved?.opacity).toBeCloseTo(0.5, 10);

    // The same resolved opacity is baked into the display list emitted by
    // stateAt at the same query time (single source of truth).
    const display = engine.stateAt(1);
    expect(isOk(display)).toBe(true);
    if (isOk(display)) {
      const cmd = display.value.find((c) => c.kind === "text");
      expect(cmd?.kind === "text" ? cmd.color.a : undefined).toBeCloseTo(0.5, 10);
    }
  });

  it("includes every primitive in the tree keyed by id", () => {
    const engine = new SceneEngine();
    const text = new TextPrimitive({ text: "hi" });
    const shape = new ShapePrimitive({ shape: "rect" });
    engine.addPrimitive(null, text);
    engine.addPrimitive(null, shape);

    const states = engine.resolvedStatesAt(0);
    expect(isOk(states)).toBe(true);
    if (isOk(states)) {
      // The scene root plus both added primitives are present.
      expect(states.value.has(text.id)).toBe(true);
      expect(states.value.has(shape.id)).toBe(true);
      expect(states.value.has(engine.getScene().root.id)).toBe(true);
    }
  });
});
