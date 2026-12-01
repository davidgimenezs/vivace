// Snapshot / example tests for representative scenes (task 13.3).
//
// These are deterministic, hermetic snapshot/example/unit tests — NOT
// property tests — that exercise the end-to-end "scene -> resolved display list
// -> Canvas 2D backend" path for representative scenes covering every primitive
// kind (text, shape, arrow, container, code block), built through the
// `SceneEngine`.
//
// They validate two things:
//
// 1. Req 12.4 — primitives emit ONLY backend-agnostic `DrawCommand`s and never
//    call rendering-backend APIs. We assert each primitive's `toDrawCommands`
//    returns the expected `DrawCommand` variant(s), that a representative
//    scene's resolved `DisplayList` contains only known backend-agnostic
//    command kinds, and that the resolved display list is identical regardless
//    of the active output format (it is expressed in logical units, so the
//    backend/format only changes projection, never the command list). The
//    display list itself is snapshotted via Vitest `toMatchSnapshot`.
//
// 2. Req 5.2 — selecting an output format renders the scene at that format's
//    resolution. We render each representative display list through
//    `Canvas2DRenderer` at each built-in format and assert the render target's
//    pixel dimensions equal the format's resolution and that `readPixels`
//    returns a correctly sized `width * height * 4` RGBA buffer.
//
// jsdom does not implement a real canvas 2D context, so — exactly like the
// existing `canvas2d-renderer.test.ts` — we drive the renderer through a
// recording stub context. Because the resolved display list is backend
// agnostic, the snapshot captures the full, deterministic scene geometry
// independent of any pixel backend.

import { describe, it, expect } from "vitest";
import type { CameraState, OutputFormat, RGBA } from "@core/index";
import { isOk } from "@core/index";
import {
  BUILTIN_FORMATS,
  SceneEngine,
  TextPrimitive,
  ShapePrimitive,
  ArrowPrimitive,
  ContainerPrimitive,
  CodeBlock,
} from "@engine/index";
import { Canvas2DRenderer } from "@render/canvas2d-renderer";
import type { DisplayList } from "@render/draw-command";

const defaultCamera: CameraState = { zoom: 1.0, center: { x: 0, y: 0 } };
const background: RGBA = { r: 16, g: 16, b: 16, a: 1 };

/** The backend-agnostic command kinds a primitive is allowed to emit (Req 12.4). */
const BACKEND_AGNOSTIC_KINDS = new Set(["text", "rect", "ellipse", "path", "arrow"]);

// --- Recording 2D-context stub (jsdom has no real canvas 2D context) ---------

type Call = { op: string; args: unknown[] };

/**
 * A recording stand-in for a 2D rendering context, mirroring the stub used by
 * `canvas2d-renderer.test.ts`. It captures the renderer's drawing calls so we
 * can confirm the pipeline runs, and returns correctly sized image data from
 * `getImageData` so `readPixels` reports the true buffer size.
 */
function makeStubContext() {
  const calls: Call[] = [];
  const record =
    (op: string) =>
    (...args: unknown[]) => {
      calls.push({ op, args });
    };
  return {
    calls,
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "",
    textBaseline: "",
    save: record("save"),
    restore: record("restore"),
    translate: record("translate"),
    rotate: record("rotate"),
    fillRect: record("fillRect"),
    strokeRect: record("strokeRect"),
    beginPath: record("beginPath"),
    closePath: record("closePath"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    ellipse: record("ellipse"),
    fill: record("fill"),
    stroke: record("stroke"),
    fillText: record("fillText"),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    }),
  };
}

/** A minimal canvas whose `getContext` returns the given recording context. */
function makeStubCanvas(ctx: unknown) {
  return {
    width: 0,
    height: 0,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
}

// --- Representative scene -----------------------------------------------------

/**
 * Build a representative scene exercising every primitive kind through the
 * `SceneEngine`: a centered title (text), a filled rectangle (shape/rect), an
 * outlined ellipse (shape/ellipse), an arrow, a syntax-highlighted Python code
 * block, and a container grouping a labelled box (text + rect). All ids,
 * positions, sizes, and colors are fixed so the resolved display list is fully
 * deterministic.
 */
function buildRepresentativeScene(): SceneEngine {
  const engine = new SceneEngine();

  engine.addPrimitive(
    null,
    new TextPrimitive({
      id: "title",
      text: "Vivace",
      position: { x: 0, y: 3 },
      sizeUnits: 0.8,
      color: { r: 235, g: 235, b: 235, a: 1 },
      fontFamily: "sans-serif",
      bold: true,
    }),
  );

  engine.addPrimitive(
    null,
    new ShapePrimitive({
      id: "panel",
      shape: "rect",
      position: { x: -3, y: 0 },
      size: { width: 2, height: 1.5 },
      fill: { r: 40, g: 90, b: 160, a: 1 },
      stroke: null,
    }),
  );

  engine.addPrimitive(
    null,
    new ShapePrimitive({
      id: "node",
      shape: "ellipse",
      position: { x: 3, y: 0 },
      size: { width: 1.5, height: 1.5 },
      fill: null,
      stroke: { color: { r: 235, g: 235, b: 235, a: 1 }, widthUnits: 0.05 },
    }),
  );

  engine.addPrimitive(
    null,
    new ArrowPrimitive({
      id: "link",
      position: { x: 0, y: 0 },
      fromOffset: { x: -1.5, y: 0 },
      toOffset: { x: 1.5, y: 0 },
      stroke: { color: { r: 200, g: 200, b: 200, a: 1 }, widthUnits: 0.05 },
      headSizeUnits: 0.3,
    }),
  );

  engine.addPrimitive(
    null,
    new CodeBlock({
      id: "snippet",
      position: { x: 0, y: -2 },
      source: "def add(a, b):\n    return a + b",
      language: "python",
      sizeUnits: 0.4,
      fontFamily: "monospace",
    }),
  );

  // Container grouping a label and its box; exercises container composition.
  const group = new ContainerPrimitive({ id: "group", position: { x: 0, y: 0 } });
  engine.addPrimitive(null, group);
  engine.addPrimitive(
    "group",
    new ShapePrimitive({
      id: "group-box",
      shape: "rect",
      position: { x: -4, y: -3 },
      size: { width: 1, height: 1 },
      fill: { r: 120, g: 60, b: 60, a: 1 },
      stroke: null,
    }),
  );
  engine.addPrimitive(
    "group",
    new TextPrimitive({
      id: "group-label",
      text: "x",
      position: { x: -4, y: -3 },
      sizeUnits: 0.5,
      color: { r: 235, g: 235, b: 235, a: 1 },
      fontFamily: "sans-serif",
    }),
  );

  return engine;
}

/** Resolve a representative scene's display list at t = 0 (asserting success). */
function representativeDisplayList(): DisplayList {
  const engine = buildRepresentativeScene();
  const result = engine.stateAt(0);
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) throw new Error("stateAt(0) unexpectedly failed");
  return result.value;
}

/** Render a display list at `format` through a stubbed Canvas2DRenderer. */
function renderAt(format: OutputFormat, displayList: DisplayList) {
  const ctx = makeStubContext();
  const canvas = makeStubCanvas(ctx);
  const renderer = new Canvas2DRenderer(canvas);
  renderer.beginFrame(format, defaultCamera, background);
  renderer.submit(displayList);
  renderer.endFrame();
  return { renderer, ctx };
}

// --- Tests --------------------------------------------------------------------

describe("representative scene resolved display list", () => {
  it("emits a stable, backend-agnostic display list for a representative scene", () => {
    const displayList = representativeDisplayList();

    // Snapshot the full resolved DrawCommand list. This directly captures that
    // primitives emit backend-agnostic draw commands in logical units (Req 12.4).
    expect(displayList).toMatchSnapshot();
  });

  it("contains only known backend-agnostic command kinds", () => {
    const displayList = representativeDisplayList();
    expect(displayList.length).toBeGreaterThan(0);
    for (const cmd of displayList) {
      expect(BACKEND_AGNOSTIC_KINDS.has(cmd.kind)).toBe(true);
    }
  });

  it("covers every representative primitive kind's emitted command variants", () => {
    const kinds = new Set(representativeDisplayList().map((c) => c.kind));
    // text (title + code-block tokens + container label), rect (panel + group
    // box), ellipse (node), arrow (link).
    expect(kinds.has("text")).toBe(true);
    expect(kinds.has("rect")).toBe(true);
    expect(kinds.has("ellipse")).toBe(true);
    expect(kinds.has("arrow")).toBe(true);
  });

  it("resolves an identical display list regardless of the active format", () => {
    // The display list is expressed in logical units, so switching formats must
    // not change it — only pixel projection differs (Req 12.4 / format
    // portability). We compare each format's resolved list to youtube_hd's.
    const baselineEngine = buildRepresentativeScene();
    const baseline = baselineEngine.stateAt(0);
    expect(isOk(baseline)).toBe(true);
    if (!isOk(baseline)) return;

    for (const format of BUILTIN_FORMATS) {
      const engine = buildRepresentativeScene();
      expect(isOk(engine.setActiveFormat(format.id))).toBe(true);
      const result = engine.stateAt(0);
      expect(isOk(result)).toBe(true);
      if (!isOk(result)) continue;
      expect(result.value).toEqual(baseline.value);
    }
  });
});

describe("rendering a representative scene at each built-in format", () => {
  it("includes all three built-in formats", () => {
    expect(BUILTIN_FORMATS.map((f) => f.id)).toEqual([
      "youtube_hd",
      "vertical_hd",
      "square_hd",
    ]);
  });

  for (const format of BUILTIN_FORMATS) {
    it(`renders at ${format.id} (${format.width}x${format.height}) with matching target and pixel buffer`, () => {
      const displayList = representativeDisplayList();
      const { renderer, ctx } = renderAt(format, displayList);

      // Req 5.2: the surface is sized to the selected format's resolution.
      expect(renderer.target).toEqual({ width: format.width, height: format.height });

      // readPixels returns a width*height*4 RGBA buffer at the format resolution.
      const pixels = renderer.readPixels();
      expect(pixels).toBeInstanceOf(Uint8ClampedArray);
      expect(pixels.length).toBe(format.width * format.height * 4);

      // The pipeline actually drew the scene (background clear + content).
      expect(ctx.calls.some((c) => c.op === "fillRect")).toBe(true);
      expect(ctx.calls.some((c) => c.op === "fillText")).toBe(true);
    });
  }
});

describe("primitives emit only backend-agnostic draw commands (Req 12.4)", () => {
  it("TextPrimitive emits a single text command", () => {
    const text = new TextPrimitive({
      id: "t",
      text: "Hello",
      sizeUnits: 0.5,
      color: { r: 1, g: 2, b: 3, a: 1 },
      fontFamily: "sans-serif",
    });
    const cmds = text.toDrawCommands(text.state());
    expect(cmds).toHaveLength(1);
    expect(cmds[0].kind).toBe("text");
  });

  it("ShapePrimitive(rect) emits a single rect command", () => {
    const rect = new ShapePrimitive({
      id: "r",
      shape: "rect",
      size: { width: 2, height: 1 },
      fill: { r: 10, g: 20, b: 30, a: 1 },
      stroke: null,
    });
    const cmds = rect.toDrawCommands(rect.state());
    expect(cmds).toHaveLength(1);
    expect(cmds[0].kind).toBe("rect");
  });

  it("ShapePrimitive(ellipse) emits a single ellipse command", () => {
    const ellipse = new ShapePrimitive({
      id: "e",
      shape: "ellipse",
      size: { width: 1.5, height: 1.5 },
      fill: null,
      stroke: { color: { r: 9, g: 9, b: 9, a: 1 }, widthUnits: 0.05 },
    });
    const cmds = ellipse.toDrawCommands(ellipse.state());
    expect(cmds).toHaveLength(1);
    expect(cmds[0].kind).toBe("ellipse");
  });

  it("ArrowPrimitive emits a single arrow command", () => {
    const arrow = new ArrowPrimitive({
      id: "a",
      fromOffset: { x: 0, y: 0 },
      toOffset: { x: 2, y: 0 },
      stroke: { color: { r: 200, g: 200, b: 200, a: 1 }, widthUnits: 0.05 },
      headSizeUnits: 0.25,
    });
    const cmds = arrow.toDrawCommands(arrow.state());
    expect(cmds).toHaveLength(1);
    expect(cmds[0].kind).toBe("arrow");
  });

  it("ContainerPrimitive composes only its children's command variants", () => {
    const container = new ContainerPrimitive({
      id: "c",
      children: [
        new TextPrimitive({ id: "c-label", text: "n", sizeUnits: 0.5 }),
        new ShapePrimitive({ id: "c-box", shape: "rect", fill: { r: 1, g: 1, b: 1, a: 1 } }),
      ],
    });
    const cmds = container.toDrawCommands(container.state());
    // One per child; no container-specific or backend-specific command.
    expect(cmds.map((c) => c.kind)).toEqual(["text", "rect"]);
    for (const cmd of cmds) {
      expect(BACKEND_AGNOSTIC_KINDS.has(cmd.kind)).toBe(true);
    }
  });

  it("CodeBlock emits only text commands, one per highlighted token", () => {
    const code = new CodeBlock({
      id: "cb",
      source: "def add(a, b):\n    return a + b",
      language: "python",
    });
    const cmds = code.toDrawCommands(code.state());
    expect(cmds.length).toBeGreaterThan(0);
    expect(cmds.every((c) => c.kind === "text")).toBe(true);

    // The emitted token count equals the addressable token count.
    let tokenCount = 0;
    for (let i = 0; i < code.lineCount(); i++) {
      const line = code.getLine(i);
      if (isOk(line)) tokenCount += line.value.tokens.length;
    }
    expect(cmds).toHaveLength(tokenCount);
  });
});
