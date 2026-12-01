// Live preview panel: renders the scene through the shared Renderer (Req 12)
// and hosts direct-manipulation editing on the preview canvas.
//
// Renders `stateAt(cursor)` through the SAME `Renderer` abstraction used to
// produce exported frames (Requirement 12.4) — the GUI injects a renderer built
// over the preview canvas, identical in type to the export renderer. The
// preview surface is sized to the active output format's aspect ratio
// (Requirement 12.2): the backing canvas takes the format's pixel resolution,
// and the element's CSS aspect-ratio mirrors it. `render()` is invoked whenever
// the timeline position changes (Requirement 12.1) or a primitive property
// changes (Requirement 12.3).
//
// Direct manipulation (this task): pointer events on the canvas select and drag
// primitives, and a double-click opens an inline editor over a text/code
// primitive. All of it maps pixels to logical units through the SAME `camera`
// the renderer draws with (so picking and rendering agree) and mutates the
// scene exclusively through the {@link GuiController} (select / setPosition /
// setText) — never a parallel model. The selection highlight is drawn as a
// DOM overlay sibling of the canvas, so it never enters the renderer's display
// list and the export path (`stateAt -> renderer.submit`) stays free of any
// selection chrome.

import type { CameraState, OutputFormat, Vec2 } from "@core/index";
import { isOk } from "@core/index";
import type { SceneEngine } from "@engine/index";
import { CodeBlock, TextPrimitive, type Primitive } from "@engine/index";
import { logicalToPixel, pixelToLogical, type Renderer } from "@render/index";
import type { GuiController } from "./controller";
import { el } from "./dom";
import { hitTest, logicalBounds } from "./hit-test";

/**
 * Builds a {@link Renderer} bound to the given preview canvas. The default
 * wiring constructs a `Canvas2DRenderer` (the same class export uses); tests
 * inject a fake to observe `beginFrame`/`submit` without a real context.
 */
export type RendererFactory = (canvas: HTMLCanvasElement) => Renderer;

/** A minimal rectangle in CSS pixels relative to a positioning context. */
interface CssBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The backing-resolution dimensions of the preview canvas. */
interface CanvasSize {
  width: number;
  height: number;
}

/** The subset of a DOMRect the pointer math needs. */
interface ClientRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Map a pointer event's client coordinates to a logical-space point.
 *
 * The canvas's CSS box (`rect`) can differ from its backing pixel resolution
 * (`canvas.width/height`), so the client offset is first scaled by
 * `canvas.width / rect.width` (and the y analogue) into backing pixels, then
 * inverted to logical units via {@link pixelToLogical} with the SAME camera the
 * renderer draws with. Pure and DOM-free for unit testing. A zero-width rect
 * (jsdom's un-laid-out default) degenerates to a 1:1 pixel scale.
 */
export function clientToLogical(
  clientX: number,
  clientY: number,
  rect: ClientRect,
  canvas: CanvasSize,
  format: OutputFormat,
  camera: CameraState,
): Vec2 {
  const scaleX = rect.width === 0 ? 1 : canvas.width / rect.width;
  const scaleY = rect.height === 0 ? 1 : canvas.height / rect.height;
  const px = (clientX - rect.left) * scaleX;
  const py = (clientY - rect.top) * scaleY;
  return pixelToLogical({ x: px, y: py }, format, camera);
}

/** State captured while a primitive is being dragged. */
interface DragState {
  /** Selected primitive id being dragged. */
  id: string;
  /** Logical point under the pointer when the drag began. */
  pointerStart: Vec2;
  /** The primitive's logical position when the drag began. */
  primStart: Vec2;
}

/** The live-preview panel, its backing render surface, and editing overlays. */
export class PreviewPanel {
  readonly root: HTMLElement;
  /** The on-screen render surface (a real `HTMLCanvasElement`, Requirement 12). */
  readonly canvas: HTMLCanvasElement;
  private readonly heading: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly renderer: Renderer;
  private readonly engine: SceneEngine;

  /** A static camera at the default view; panning/zoom is out of scope here. */
  private readonly camera: CameraState = { zoom: 1, center: { x: 0, y: 0 } };

  /** Active drag, or `null` when no primitive is being dragged. */
  private drag: DragState | null = null;
  /** The active inline text editor, or `null` when none is open. */
  private editor: HTMLInputElement | HTMLTextAreaElement | null = null;

  constructor(
    private readonly controller: GuiController,
    rendererFactory: RendererFactory,
  ) {
    this.engine = controller.engine;
    this.heading = el("h2", { class: "vv-panel__title" });
    this.canvas = el("canvas", { class: "vv-preview__canvas", dataset: { role: "preview" } });
    this.renderer = rendererFactory(this.canvas);

    // The selection highlight: an overlay sibling of the canvas. It is pure DOM
    // chrome and never enters the renderer's display list, so the export path
    // stays free of selection decoration.
    this.overlay = el("div", { class: "vv-preview__selection", dataset: { role: "selection" } });
    this.overlay.style.display = "none";

    // The stage is the positioning context for the canvas and its overlays.
    this.stage = el("div", { class: "vv-preview__stage" }, [this.canvas, this.overlay]);

    this.root = el("section", { class: "vv-panel vv-panel--preview" }, [
      this.heading,
      el("div", { class: "vv-preview__frame" }, [this.stage]),
    ]);

    this.attachPointerHandlers();
    this.refresh();
  }

  /** Re-resolve the heading, size the surface to the format, and re-render. */
  refresh(): void {
    this.heading.textContent = this.controller.t("gui.panel.preview");
    this.applyAspectRatio();
    this.render();
  }

  /** Render the current timeline position through the shared renderer. */
  render(): void {
    const format = this.engine.activeFormat();
    const scene = this.engine.getScene();
    const state = this.engine.stateAt(this.controller.cursor());

    this.renderer.beginFrame(format, this.camera, scene.background);
    if (isOk(state)) {
      this.renderer.submit(state.value);
    }
    this.renderer.endFrame();

    // Reposition the selection highlight AFTER submitting the scene — it is a
    // separate DOM overlay, not part of the submitted display list.
    this.updateOverlay();
  }

  // --- Direct manipulation: selection, drag, and inline editing ---

  /** Wire pointer + double-click handlers that drive selection/drag/editing. */
  private attachPointerHandlers(): void {
    this.canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    this.canvas.addEventListener("pointermove", (e) => this.onPointerMove(e));
    this.canvas.addEventListener("pointerup", (e) => this.onPointerUp(e));
    this.canvas.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    this.canvas.addEventListener("dblclick", (e) => this.onDoubleClick(e));
  }

  /** Hit-test on press: select + begin a drag, or clear the selection. */
  private onPointerDown(e: PointerEvent): void {
    const logical = this.eventToLogical(e);
    const hit = hitTest(this.engine.getScene().root, logical);
    if (hit === null) {
      this.controller.select(null);
      return;
    }
    this.controller.select(hit.id);
    const primitive = this.engine.getPrimitive(hit.id);
    if (primitive === undefined) {
      return;
    }
    this.drag = {
      id: hit.id,
      pointerStart: logical,
      primStart: { x: primitive.position.x, y: primitive.position.y },
    };
    // Keep receiving moves if the pointer leaves the canvas mid-drag.
    if (typeof this.canvas.setPointerCapture === "function" && e.pointerId !== undefined) {
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Capture is best-effort; dragging still works without it.
      }
    }
    if (typeof e.preventDefault === "function") {
      e.preventDefault();
    }
  }

  /** While dragging, move the selected primitive to follow the pointer. */
  private onPointerMove(e: PointerEvent): void {
    if (this.drag === null) {
      return;
    }
    const logical = this.eventToLogical(e);
    const dx = logical.x - this.drag.pointerStart.x;
    const dy = logical.y - this.drag.pointerStart.y;
    this.controller.setPosition(this.drag.primStart.x + dx, this.drag.primStart.y + dy);
  }

  /** End the active drag (if any) and release any pointer capture. */
  private onPointerUp(e: PointerEvent): void {
    if (this.drag === null) {
      return;
    }
    this.drag = null;
    if (typeof this.canvas.releasePointerCapture === "function" && e.pointerId !== undefined) {
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // No-op if capture was never established.
      }
    }
  }

  /** Open an inline editor when a text/code primitive is double-clicked. */
  private onDoubleClick(e: MouseEvent): void {
    const logical = this.eventToLogical(e);
    const hit = hitTest(this.engine.getScene().root, logical);
    if (hit instanceof TextPrimitive) {
      this.openEditor(hit.id, hit.text, false);
    } else if (hit instanceof CodeBlock) {
      this.openEditor(hit.id, hit.source, true);
    }
  }

  /**
   * Show an inline editor (an `<input>` for single-line text, a `<textarea>`
   * for multi-line code) over the primitive's projected box, prefilled with its
   * current text. Commit via {@link GuiController.setText}; cancel discards.
   */
  private openEditor(id: string, value: string, multiline: boolean): void {
    this.removeEditor();
    // Ensure the edited primitive is the active selection so setText targets it.
    this.controller.select(id);

    const editor = multiline
      ? el("textarea", { class: "vv-preview__editor", dataset: { role: "text-editor" } })
      : el("input", { class: "vv-preview__editor", type: "text", dataset: { role: "text-editor" } });
    editor.value = value;
    this.editor = editor;

    let settled = false;
    const commit = (): void => {
      if (settled) return;
      settled = true;
      const next = editor.value;
      this.removeEditor();
      this.controller.setText(next);
    };
    const cancel = (): void => {
      if (settled) return;
      settled = true;
      this.removeEditor();
    };

    editor.addEventListener("keydown", ((ke: KeyboardEvent) => {
      if (ke.key === "Escape") {
        ke.preventDefault();
        cancel();
      } else if (ke.key === "Enter" && (!multiline || ke.ctrlKey)) {
        // Single-line commits on Enter; multi-line commits on Ctrl+Enter so a
        // bare Enter can insert a newline.
        ke.preventDefault();
        commit();
      }
    }) as EventListener);
    editor.addEventListener("blur", () => commit());

    const box = this.cssBoxFor(id);
    editor.style.position = "absolute";
    editor.style.left = `${box?.left ?? 0}px`;
    editor.style.top = `${box?.top ?? 0}px`;
    if (box) {
      editor.style.width = `${Math.max(box.width, 40)}px`;
      if (multiline) {
        editor.style.height = `${Math.max(box.height, 40)}px`;
      }
    }

    this.stage.append(editor);
    editor.focus();
    if (typeof editor.select === "function") {
      editor.select();
    }
  }

  /** Remove the inline editor from the DOM, if one is open. */
  private removeEditor(): void {
    const editor = this.editor;
    if (editor === null) {
      return;
    }
    // Clear the reference first so the blur handler the removal may trigger is a
    // no-op rather than re-entering commit/cancel.
    this.editor = null;
    editor.remove();
  }

  /** Convert a pointer/mouse event's client coords to a logical-space point. */
  private eventToLogical(e: { clientX: number; clientY: number }): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return clientToLogical(e.clientX, e.clientY, rect, this.canvas, this.engine.activeFormat(), this.camera);
  }

  /**
   * Reflect the current selection in the highlight overlay: size and position it
   * over the selected primitive's projected logical bounds, or hide it when
   * nothing pickable is selected. Overlay-only — never part of the export list.
   */
  private updateOverlay(): void {
    const id = this.controller.selectedId();
    const primitive = id === null ? undefined : this.engine.getPrimitive(id);
    const box = primitive === undefined ? null : this.cssBoxFor(primitive);
    if (box === null) {
      this.overlay.style.display = "none";
      return;
    }
    this.overlay.style.display = "";
    this.overlay.style.left = `${box.left}px`;
    this.overlay.style.top = `${box.top}px`;
    this.overlay.style.width = `${box.width}px`;
    this.overlay.style.height = `${box.height}px`;
  }

  /**
   * The CSS-pixel box (relative to the stage) covering a primitive's logical
   * bounds, projected through the same camera the renderer uses, or `null` for a
   * primitive with no own geometry (a container). Used for both the selection
   * highlight and the inline editor so they align with what is drawn/picked.
   */
  private cssBoxFor(primitive: Primitive | string): CssBox | null {
    const target = typeof primitive === "string" ? this.engine.getPrimitive(primitive) : primitive;
    if (target === undefined) {
      return null;
    }
    const bounds = logicalBounds(target);
    if (bounds === null) {
      return null;
    }
    const format = this.engine.activeFormat();
    // +y is up in logical space but down in pixels: maxY maps to the top edge.
    const topLeft = logicalToPixel({ x: bounds.minX, y: bounds.maxY }, format, this.camera);
    const bottomRight = logicalToPixel({ x: bounds.maxX, y: bounds.minY }, format, this.camera);

    const canvasRect = this.canvas.getBoundingClientRect();
    const stageRect = this.stage.getBoundingClientRect();
    const scaleX = this.canvas.width === 0 ? 1 : canvasRect.width / this.canvas.width;
    const scaleY = this.canvas.height === 0 ? 1 : canvasRect.height / this.canvas.height;
    const offsetX = canvasRect.left - stageRect.left;
    const offsetY = canvasRect.top - stageRect.top;

    return {
      left: offsetX + topLeft.x * scaleX,
      top: offsetY + topLeft.y * scaleY,
      width: (bottomRight.x - topLeft.x) * scaleX,
      height: (bottomRight.y - topLeft.y) * scaleY,
    };
  }

  /**
   * Size the preview to the active format's aspect ratio (Requirement 12.2).
   *
   * The backing canvas is set to the format's pixel resolution (the renderer
   * also enforces this in `beginFrame`), and the element's CSS `aspect-ratio`
   * is set to `width / height` so the displayed box matches the output format
   * regardless of the CSS pixel size it is laid out at.
   */
  private applyAspectRatio(): void {
    const format = this.engine.activeFormat();
    this.canvas.width = format.width;
    this.canvas.height = format.height;
    this.canvas.style.aspectRatio = `${format.width} / ${format.height}`;
  }
}
