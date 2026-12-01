// Canvas 2D backend for the Renderer abstraction.
//
// `Canvas2DRenderer` is the concrete `Renderer` (task 13.2) that draws a
// backend-agnostic display list (`DrawCommand[]`, in logical units) onto a
// 2D canvas. It wraps either an `HTMLCanvasElement` (on-screen live preview)
// or an `OffscreenCanvas` (off-screen frame capture for export), obtaining a
// `2d` context from whichever surface it is given.
//
// All logical->pixel math goes through the pure projection module: every
// logical coordinate is mapped with `logicalToPixel(p, format, camera)` and
// every logical LENGTH with `length * pixelsPerUnit(format) * camera.zoom`
// (Requirements 4.3, 11.1). Per-command opacity is honored through the color
// alpha carried by each command (primitives bake resolved opacity into the
// alpha channel; see engine/primitive), which Canvas applies as `globalAlpha`
// would; rotation is applied by rotating the canvas around the projected
// position (Requirement 6.5). Because the renderer only ever consumes
// `DrawCommand`s, a future CanvasKit/Skia backend can reinterpret the same
// commands without touching the scene engine. See design.md "Renderer
// Abstraction".

import type { CameraState, OutputFormat, RGBA, Stroke, Vec2 } from "@core/index";
import type { DrawCommand } from "./draw-command";
import { logicalToPixel, pixelsPerUnit } from "./projection";
import type { Renderer, RenderTarget } from "./renderer";

/**
 * A 2D drawing surface accepted by {@link Canvas2DRenderer}: an on-screen
 * `HTMLCanvasElement` (preview) or an off-screen `OffscreenCanvas` (export).
 */
export type Canvas2DSurface = HTMLCanvasElement | OffscreenCanvas;

/**
 * The 2D rendering context shared by both surface kinds. The two concrete
 * context types differ only in their owning canvas; every drawing primitive
 * this renderer uses is common to both.
 */
type Canvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Format an {@link RGBA} (r,g,b in 0..255, a in 0..1) as a CSS color string. */
export function rgbaToCss(color: RGBA): string {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a})`;
}

/**
 * Obtain a 2D context from either surface kind without tripping over the
 * differing `getContext` overloads, and without referencing `OffscreenCanvas`
 * in environments (e.g. jsdom) where it is undefined. Returns `null` when the
 * surface cannot provide a 2D context (e.g. jsdom without the `canvas`
 * package), so construction never throws.
 */
function get2DContext(surface: Canvas2DSurface): Canvas2DContext | null {
  try {
    if (typeof OffscreenCanvas !== "undefined" && surface instanceof OffscreenCanvas) {
      return surface.getContext("2d");
    }
    return (surface as HTMLCanvasElement).getContext("2d");
  } catch {
    return null;
  }
}

/**
 * Canvas 2D implementation of {@link Renderer}.
 *
 * Construct it around an `HTMLCanvasElement` (preview) or an `OffscreenCanvas`
 * (export); the same instance then runs the per-frame cycle
 * `beginFrame -> submit* -> endFrame` and exposes the frame via
 * {@link readPixels}.
 */
export class Canvas2DRenderer implements Renderer {
  private readonly canvas: Canvas2DSurface;
  private readonly ctx: Canvas2DContext | null;

  /** Format + camera bound by the most recent {@link beginFrame}. */
  private format: OutputFormat | null = null;
  private camera: CameraState | null = null;

  constructor(canvas: Canvas2DSurface) {
    this.canvas = canvas;
    this.ctx = get2DContext(canvas);
  }

  /** Whether a usable 2D context was obtained (false under headless jsdom). */
  get hasContext(): boolean {
    return this.ctx !== null;
  }

  get target(): RenderTarget {
    return { width: this.canvas.width, height: this.canvas.height };
  }

  beginFrame(format: OutputFormat, camera: CameraState, background: RGBA): void {
    // Resize the surface to the format's pixel resolution (Requirement 5.2).
    // Setting width/height also resets canvas state, so we do it first.
    if (this.canvas.width !== format.width) {
      this.canvas.width = format.width;
    }
    if (this.canvas.height !== format.height) {
      this.canvas.height = format.height;
    }

    // Bind projection inputs for this frame's `submit` calls.
    this.format = format;
    this.camera = camera;

    const ctx = this.ctx;
    if (!ctx) return;

    // Clear the whole frame to the background color.
    ctx.globalAlpha = 1;
    ctx.fillStyle = rgbaToCss(background);
    ctx.fillRect(0, 0, format.width, format.height);
  }

  submit(commands: DrawCommand[]): void {
    const ctx = this.ctx;
    const format = this.format;
    const camera = this.camera;
    // Defensive: nothing to project onto until a frame has begun.
    if (!ctx || !format || !camera) return;

    // Uniform pixels-per-logical-unit scale for lengths (Requirements 4.3, 11.1).
    const scale = pixelsPerUnit(format) * camera.zoom;

    for (const cmd of commands) {
      this.draw(ctx, cmd, format, camera, scale);
    }
  }

  endFrame(): void {
    // On-screen canvases present implicitly; off-screen surfaces require no
    // finalization here. No-op.
  }

  readPixels(): Uint8ClampedArray {
    const { width, height } = this.canvas;
    const ctx = this.ctx;
    if (!ctx) {
      // Headless surface (no 2D context): report a correctly-sized empty frame
      // rather than throwing, so the pipeline remains robust.
      return new Uint8ClampedArray(width * height * 4);
    }
    return ctx.getImageData(0, 0, width, height).data;
  }

  // --- command dispatch -----------------------------------------------------

  private draw(
    ctx: Canvas2DContext,
    cmd: DrawCommand,
    format: OutputFormat,
    camera: CameraState,
    scale: number,
  ): void {
    const project = (p: Vec2): Vec2 => logicalToPixel(p, format, camera);

    switch (cmd.kind) {
      case "text": {
        const pos = project(cmd.pos);
        const fontPx = cmd.sizeUnits * scale;
        ctx.globalAlpha = 1;
        ctx.font = `${cmd.italic ? "italic " : ""}${cmd.bold ? "bold " : ""}${fontPx}px ${cmd.fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = rgbaToCss(cmd.color);
        ctx.fillText(cmd.text, pos.x, pos.y);
        return;
      }

      case "rect": {
        const center = project(cmd.pos);
        const w = cmd.widthUnits * scale;
        const h = cmd.heightUnits * scale;
        // Logical rotation is CCW about +y-up; pixel space flips y, so the
        // canvas rotates by the negated angle to match (see design notes).
        const angle = -(cmd.rotationDeg * Math.PI) / 180;
        ctx.save();
        ctx.translate(center.x, center.y);
        ctx.rotate(angle);
        ctx.globalAlpha = 1;
        if (cmd.fill) {
          ctx.fillStyle = rgbaToCss(cmd.fill);
          ctx.fillRect(-w / 2, -h / 2, w, h);
        }
        if (cmd.stroke) {
          this.applyStroke(ctx, cmd.stroke, scale);
          ctx.strokeRect(-w / 2, -h / 2, w, h);
        }
        ctx.restore();
        return;
      }

      case "ellipse": {
        const center = project(cmd.pos);
        const rx = cmd.rxUnits * scale;
        const ry = cmd.ryUnits * scale;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.ellipse(center.x, center.y, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
        if (cmd.fill) {
          ctx.fillStyle = rgbaToCss(cmd.fill);
          ctx.fill();
        }
        if (cmd.stroke) {
          this.applyStroke(ctx, cmd.stroke, scale);
          ctx.stroke();
        }
        return;
      }

      case "path": {
        if (cmd.points.length === 0) return;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        const first = project(cmd.points[0]);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < cmd.points.length; i++) {
          const p = project(cmd.points[i]);
          ctx.lineTo(p.x, p.y);
        }
        if (cmd.closed) ctx.closePath();
        if (cmd.fill) {
          ctx.fillStyle = rgbaToCss(cmd.fill);
          ctx.fill();
        }
        if (cmd.stroke) {
          this.applyStroke(ctx, cmd.stroke, scale);
          ctx.stroke();
        }
        return;
      }

      case "arrow": {
        const from = project(cmd.from);
        const to = project(cmd.to);
        ctx.globalAlpha = 1;

        // Shaft.
        this.applyStroke(ctx, cmd.stroke, scale);
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();

        // Triangular head at `to`, oriented along the (pixel-space) direction.
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const len = Math.hypot(dx, dy);
        if (len > 0) {
          const ux = dx / len;
          const uy = dy / len;
          const perpX = -uy;
          const perpY = ux;
          const headLen = cmd.headSizeUnits * scale;
          const halfW = headLen * 0.5;
          const baseX = to.x - ux * headLen;
          const baseY = to.y - uy * headLen;
          ctx.beginPath();
          ctx.moveTo(to.x, to.y);
          ctx.lineTo(baseX + perpX * halfW, baseY + perpY * halfW);
          ctx.lineTo(baseX - perpX * halfW, baseY - perpY * halfW);
          ctx.closePath();
          ctx.fillStyle = rgbaToCss(cmd.stroke.color);
          ctx.fill();
        }
        return;
      }
    }
  }

  /** Apply a {@link Stroke}'s color and (pixel-scaled) width to the context. */
  private applyStroke(ctx: Canvas2DContext, stroke: Stroke, scale: number): void {
    ctx.strokeStyle = rgbaToCss(stroke.color);
    ctx.lineWidth = stroke.widthUnits * scale;
  }
}
