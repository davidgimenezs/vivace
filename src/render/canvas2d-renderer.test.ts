import { describe, it, expect } from "vitest";
import type { CameraState, OutputFormat, RGBA } from "@core/index";
import type { DrawCommand } from "@render/draw-command";
import { Canvas2DRenderer, rgbaToCss } from "@render/canvas2d-renderer";
import { logicalToPixel, pixelsPerUnit } from "@render/projection";

const youtubeHd: OutputFormat = { id: "youtube_hd", width: 1920, height: 1080, fps: 60 };
const defaultCamera: CameraState = { zoom: 1.0, center: { x: 0, y: 0 } };
const black: RGBA = { r: 0, g: 0, b: 0, a: 1 };

/** A single recorded 2D-context operation: method name plus its arguments. */
type Call = { op: string; args: unknown[] };

/**
 * A recording stand-in for a 2D rendering context. jsdom does not implement a
 * real canvas 2D context, so we capture the renderer's calls and assert on them
 * directly (the actual pixel output is covered by the optional snapshot task).
 */
function makeStubContext() {
  const calls: Call[] = [];
  const record = (op: string) => (...args: unknown[]) => {
    calls.push({ op, args });
  };
  const ctx = {
    calls,
    // Mutable style/state properties the renderer assigns to.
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
  return ctx;
}

/** A minimal canvas exposing `getContext` returning the given (or null) context. */
function makeStubCanvas(ctx: unknown) {
  return {
    width: 0,
    height: 0,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
}

describe("rgbaToCss", () => {
  it("formats an RGBA as a CSS rgba() string with 0..255 channels and 0..1 alpha", () => {
    expect(rgbaToCss({ r: 12, g: 34, b: 56, a: 0.5 })).toBe("rgba(12, 34, 56, 0.5)");
  });
});

describe("Canvas2DRenderer construction", () => {
  it("constructs without throwing when getContext returns null (headless jsdom)", () => {
    const renderer = new Canvas2DRenderer(makeStubCanvas(null));
    expect(renderer.hasContext).toBe(false);
    // readPixels stays robust: a correctly sized, zeroed buffer.
    expect(renderer.readPixels()).toEqual(new Uint8ClampedArray(0));
  });

  it("reports target dimensions from the canvas", () => {
    const canvas = makeStubCanvas(makeStubContext());
    canvas.width = 320;
    canvas.height = 240;
    const renderer = new Canvas2DRenderer(canvas);
    expect(renderer.target).toEqual({ width: 320, height: 240 });
  });
});

describe("Canvas2DRenderer.beginFrame", () => {
  it("resizes the canvas to the format resolution and clears to the background", () => {
    const ctx = makeStubContext();
    const canvas = makeStubCanvas(ctx);
    const renderer = new Canvas2DRenderer(canvas);

    renderer.beginFrame(youtubeHd, defaultCamera, black);

    expect(canvas.width).toBe(1920);
    expect(canvas.height).toBe(1080);
    expect(renderer.target).toEqual({ width: 1920, height: 1080 });

    const fill = ctx.calls.find((c) => c.op === "fillRect");
    expect(fill).toBeDefined();
    expect(fill?.args).toEqual([0, 0, 1920, 1080]);
    expect(ctx.fillStyle).toBe(rgbaToCss(black));
  });
});

describe("Canvas2DRenderer.submit", () => {
  it("projects a text command's position to pixels and centers it", () => {
    const ctx = makeStubContext();
    const renderer = new Canvas2DRenderer(makeStubCanvas(ctx));
    renderer.beginFrame(youtubeHd, defaultCamera, black);

    const cmd: DrawCommand = {
      kind: "text",
      pos: { x: 0, y: 0 },
      text: "hi",
      sizeUnits: 1,
      color: { r: 255, g: 255, b: 255, a: 1 },
      fontFamily: "sans-serif",
      bold: false,
      italic: false,
      align: "center",
    };
    renderer.submit([cmd]);

    const expected = logicalToPixel(cmd.pos, youtubeHd, defaultCamera);
    const draw = ctx.calls.find((c) => c.op === "fillText");
    expect(draw?.args).toEqual(["hi", expected.x, expected.y]);
    expect(ctx.textAlign).toBe("center");
  });

  it("scales rect lengths by pixelsPerUnit*zoom and rotates around the projected center", () => {
    const ctx = makeStubContext();
    const renderer = new Canvas2DRenderer(makeStubCanvas(ctx));
    renderer.beginFrame(youtubeHd, defaultCamera, black);

    const cmd: DrawCommand = {
      kind: "rect",
      pos: { x: 0, y: 0 },
      widthUnits: 2,
      heightUnits: 1,
      fill: { r: 10, g: 20, b: 30, a: 1 },
      stroke: null,
      rotationDeg: 90,
    };
    ctx.calls.length = 0; // ignore the beginFrame clear; inspect only the rect draw
    renderer.submit([cmd]);

    const scale = pixelsPerUnit(youtubeHd) * defaultCamera.zoom;
    const center = logicalToPixel(cmd.pos, youtubeHd, defaultCamera);

    const translate = ctx.calls.find((c) => c.op === "translate");
    expect(translate?.args).toEqual([center.x, center.y]);
    expect(ctx.calls.some((c) => c.op === "rotate")).toBe(true);

    const fillRect = ctx.calls.filter((c) => c.op === "fillRect").at(-1);
    const w = 2 * scale;
    const h = 1 * scale;
    expect(fillRect?.args).toEqual([-w / 2, -h / 2, w, h]);

    // save/restore must bracket the rotated draw.
    expect(ctx.calls[0].op).toBe("save");
    expect(ctx.calls[ctx.calls.length - 1].op).toBe("restore");
  });

  it("draws an ellipse with pixel radii via ctx.ellipse", () => {
    const ctx = makeStubContext();
    const renderer = new Canvas2DRenderer(makeStubCanvas(ctx));
    renderer.beginFrame(youtubeHd, defaultCamera, black);

    const cmd: DrawCommand = {
      kind: "ellipse",
      pos: { x: 0, y: 0 },
      rxUnits: 1,
      ryUnits: 0.5,
      fill: { r: 1, g: 2, b: 3, a: 1 },
      stroke: null,
    };
    renderer.submit([cmd]);

    const scale = pixelsPerUnit(youtubeHd) * defaultCamera.zoom;
    const center = logicalToPixel(cmd.pos, youtubeHd, defaultCamera);
    const ellipse = ctx.calls.find((c) => c.op === "ellipse");
    expect(ellipse?.args).toEqual([center.x, center.y, 1 * scale, 0.5 * scale, 0, 0, Math.PI * 2]);
  });

  it("traces a closed path through projected points", () => {
    const ctx = makeStubContext();
    const renderer = new Canvas2DRenderer(makeStubCanvas(ctx));
    renderer.beginFrame(youtubeHd, defaultCamera, black);

    const points = [
      { x: -1, y: -1 },
      { x: 1, y: -1 },
      { x: 0, y: 1 },
    ];
    const cmd: DrawCommand = {
      kind: "path",
      points,
      closed: true,
      fill: { r: 9, g: 9, b: 9, a: 1 },
      stroke: null,
    };
    renderer.submit([cmd]);

    const moveTo = ctx.calls.find((c) => c.op === "moveTo");
    const first = logicalToPixel(points[0], youtubeHd, defaultCamera);
    expect(moveTo?.args).toEqual([first.x, first.y]);
    expect(ctx.calls.filter((c) => c.op === "lineTo")).toHaveLength(2);
    expect(ctx.calls.some((c) => c.op === "closePath")).toBe(true);
  });

  it("draws an arrow shaft plus a filled triangular head", () => {
    const ctx = makeStubContext();
    const renderer = new Canvas2DRenderer(makeStubCanvas(ctx));
    renderer.beginFrame(youtubeHd, defaultCamera, black);

    const cmd: DrawCommand = {
      kind: "arrow",
      from: { x: 0, y: 0 },
      to: { x: 2, y: 0 },
      stroke: { color: { r: 200, g: 200, b: 200, a: 1 }, widthUnits: 0.05 },
      headSizeUnits: 0.25,
    };
    renderer.submit([cmd]);

    const from = logicalToPixel(cmd.from, youtubeHd, defaultCamera);
    const to = logicalToPixel(cmd.to, youtubeHd, defaultCamera);
    const moveTos = ctx.calls.filter((c) => c.op === "moveTo");
    // First moveTo is the shaft start.
    expect(moveTos[0].args).toEqual([from.x, from.y]);
    const shaftLine = ctx.calls.find((c) => c.op === "lineTo");
    expect(shaftLine?.args).toEqual([to.x, to.y]);
    // The head is filled (a triangle) and the shaft is stroked.
    expect(ctx.calls.some((c) => c.op === "stroke")).toBe(true);
    expect(ctx.calls.some((c) => c.op === "fill")).toBe(true);
  });

  it("is a no-op when no frame has begun (no format/camera bound)", () => {
    const ctx = makeStubContext();
    const renderer = new Canvas2DRenderer(makeStubCanvas(ctx));
    renderer.submit([
      { kind: "text", pos: { x: 0, y: 0 }, text: "x", sizeUnits: 1, color: black, fontFamily: "sans-serif", bold: false, italic: false, align: "center" },
    ]);
    expect(ctx.calls).toHaveLength(0);
  });
});

describe("Canvas2DRenderer.readPixels", () => {
  it("returns a width*height*4 RGBA buffer via getImageData", () => {
    const ctx = makeStubContext();
    const canvas = makeStubCanvas(ctx);
    const renderer = new Canvas2DRenderer(canvas);
    renderer.beginFrame(youtubeHd, defaultCamera, black);
    const px = renderer.readPixels();
    expect(px).toBeInstanceOf(Uint8ClampedArray);
    expect(px.length).toBe(1920 * 1080 * 4);
  });
});
