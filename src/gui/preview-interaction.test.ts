import { describe, it, expect } from "vitest";
import type { CameraState, OutputFormat, RGBA } from "@core/index";
import type { DrawCommand, Renderer, RenderTarget } from "@render/index";
import { CodeBlock, SceneEngine, TextPrimitive } from "@engine/index";
import { LocalizationService } from "@l10n/index";
import { AuthoringGui } from "@gui/index";
import { clientToLogical } from "./preview-panel";

// jsdom DOM-wiring tests for direct manipulation on the preview canvas
// (selection, drag, inline text editing) plus the properties-panel text field
// and a guard that selection chrome never enters the export display list.
//
// jsdom has no 2D context and lays the canvas out at a 0x0 rect, so each test
// stubs the canvas `getBoundingClientRect` to a known box and dispatches
// MouseEvents typed as pointer/dblclick events (jsdom lacks PointerEvent but
// MouseEvent carries clientX/clientY). The pixel<->logical core is also unit-
// tested directly via the exported `clientToLogical` helper.

/** A recording fake {@link Renderer}; mirrors the one in authoring-gui.test.ts. */
class FakeRenderer implements Renderer {
  beginFrameCount = 0;
  lastCommands: DrawCommand[] = [];
  constructor(private readonly canvas: HTMLCanvasElement) {}
  beginFrame(format: OutputFormat, _camera: CameraState, _background: RGBA): void {
    this.beginFrameCount += 1;
    this.canvas.width = format.width;
    this.canvas.height = format.height;
  }
  submit(commands: DrawCommand[]): void {
    this.lastCommands = commands;
  }
  endFrame(): void {}
  readPixels(): Uint8ClampedArray {
    return new Uint8ClampedArray(this.canvas.width * this.canvas.height * 4);
  }
  get target(): RenderTarget {
    return { width: this.canvas.width, height: this.canvas.height };
  }
}

function makeGui() {
  let renderer!: FakeRenderer;
  const gui = new AuthoringGui({
    engine: new SceneEngine(),
    localization: new LocalizationService(),
    rendererFactory: (canvas) => (renderer = new FakeRenderer(canvas)),
    versionProvider: async () => "1.2.3",
  });
  return { gui, renderer };
}

function previewCanvas(gui: AuthoringGui): HTMLCanvasElement {
  const canvas = gui.element.querySelector<HTMLCanvasElement>('[data-role="preview"]');
  if (!canvas) throw new Error("preview canvas not found");
  return canvas;
}

/** Stub a canvas's layout rect to a known box (jsdom defaults to 0x0). */
function stubRect(canvas: HTMLCanvasElement, box: { left: number; top: number; width: number; height: number }): void {
  canvas.getBoundingClientRect = () =>
    ({
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      right: box.left + box.width,
      bottom: box.top + box.height,
      x: box.left,
      y: box.top,
      toJSON() {},
    }) as DOMRect;
}

/** Dispatch a pointer/mouse event of `type` at the given client coordinates. */
function firePointer(target: EventTarget, type: string, clientX: number, clientY: number): void {
  const e = new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
}

// The default youtube_hd format (1920x1080) at camera zoom 1, center origin:
// pixelsPerUnit = 1080 / 9 = 120, logical origin at pixel (960, 540).
const RECT = { left: 0, top: 0, width: 1920, height: 1080 };

describe("clientToLogical (pure pixel<->logical mapping)", () => {
  const format: OutputFormat = { id: "youtube_hd", width: 1920, height: 1080, fps: 30 };
  const camera: CameraState = { zoom: 1, center: { x: 0, y: 0 } };

  it("maps the frame center to the logical origin", () => {
    const p = clientToLogical(960, 540, RECT, { width: 1920, height: 1080 }, format, camera);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(0);
  });

  it("maps a +x/+y client offset to logical units (y flips)", () => {
    const p = clientToLogical(960 + 120, 540 - 120, RECT, { width: 1920, height: 1080 }, format, camera);
    expect(p.x).toBeCloseTo(1);
    expect(p.y).toBeCloseTo(1);
  });

  it("scales by the CSS-vs-backing ratio when the rect is smaller", () => {
    // CSS box is half the backing resolution: a client offset counts double.
    const smallRect = { left: 0, top: 0, width: 960, height: 540 };
    const p = clientToLogical(480 + 60, 270, smallRect, { width: 1920, height: 1080 }, format, camera);
    // 60 css px * (1920/960)=2 -> 120 backing px -> 1 logical unit.
    expect(p.x).toBeCloseTo(1);
    expect(p.y).toBeCloseTo(0);
  });
});

describe("preview — selection by click (Requirement 13.1)", () => {
  it("selects the primitive under a pointerdown", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape"); // 2x1 rect at origin
    const shapeId = gui.selectedId()!;
    gui.select(null);
    expect(gui.selectedId()).toBeNull();

    const canvas = previewCanvas(gui);
    stubRect(canvas, RECT);
    firePointer(canvas, "pointerdown", 960, 540); // logical (0,0)

    expect(gui.selectedId()).toBe(shapeId);
  });

  it("clears the selection when clicking empty space", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    expect(gui.selectedId()).not.toBeNull();

    const canvas = previewCanvas(gui);
    stubRect(canvas, RECT);
    // Far corner, well outside the 2x1 shape at the origin.
    firePointer(canvas, "pointerdown", 10, 10);

    expect(gui.selectedId()).toBeNull();
  });
});

describe("preview — drag to move (Requirements 13.2, 6.4)", () => {
  it("moves the selected primitive via the engine across a drag gesture", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;
    expect(gui.engine.getPrimitive(id)!.position).toEqual({ x: 0, y: 0 });

    const canvas = previewCanvas(gui);
    stubRect(canvas, RECT);

    firePointer(canvas, "pointerdown", 960, 540); // grab at logical (0,0)
    firePointer(canvas, "pointermove", 960 + 240, 540 - 120); // to logical (2, 1)
    firePointer(canvas, "pointerup", 960 + 240, 540 - 120);

    const pos = gui.engine.getPrimitive(id)!.position;
    expect(pos.x).toBeCloseTo(2);
    expect(pos.y).toBeCloseTo(1);
  });

  it("does not move anything when the drag starts on empty space", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;

    const canvas = previewCanvas(gui);
    stubRect(canvas, RECT);

    firePointer(canvas, "pointerdown", 10, 10); // empty -> clears selection, no drag
    firePointer(canvas, "pointermove", 500, 500);
    firePointer(canvas, "pointerup", 500, 500);

    expect(gui.engine.getPrimitive(id)!.position).toEqual({ x: 0, y: 0 });
  });
});

describe("preview — double-click inline text editing", () => {
  it("opens an editor over a text primitive and commits via setText", () => {
    const { gui } = makeGui();
    gui.addPrimitive("text"); // TextPrimitive "Text" at origin
    const id = gui.selectedId()!;

    const canvas = previewCanvas(gui);
    stubRect(canvas, RECT);

    firePointer(canvas, "dblclick", 960, 540);

    const editor = gui.element.querySelector<HTMLInputElement>('[data-role="text-editor"]');
    expect(editor).not.toBeNull();
    expect(editor!.tagName).toBe("INPUT");
    expect(editor!.value).toBe("Text");

    editor!.value = "Renamed";
    editor!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    const primitive = gui.engine.getPrimitive(id) as TextPrimitive;
    expect(primitive.text).toBe("Renamed");
    // The editor is removed after commit.
    expect(gui.element.querySelector('[data-role="text-editor"]')).toBeNull();
  });

  it("uses a textarea for a code block and commits on Ctrl+Enter", () => {
    const { gui } = makeGui();
    gui.addPrimitive("code");
    const id = gui.selectedId()!;

    const canvas = previewCanvas(gui);
    stubRect(canvas, RECT);

    firePointer(canvas, "dblclick", 960, 540);

    const editor = gui.element.querySelector<HTMLTextAreaElement>('[data-role="text-editor"]');
    expect(editor).not.toBeNull();
    expect(editor!.tagName).toBe("TEXTAREA");

    editor!.value = "int main() {}";
    editor!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));

    // CodeBlock is replaced with the same id; its source reflects the edit.
    const primitive = gui.engine.getPrimitive(id) as CodeBlock;
    expect(primitive.source).toBe("int main() {}");
  });

  it("cancels editing on Escape without changing the text", () => {
    const { gui } = makeGui();
    gui.addPrimitive("text");
    const id = gui.selectedId()!;

    const canvas = previewCanvas(gui);
    stubRect(canvas, RECT);
    firePointer(canvas, "dblclick", 960, 540);

    const editor = gui.element.querySelector<HTMLInputElement>('[data-role="text-editor"]')!;
    editor.value = "Discarded";
    editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    expect((gui.engine.getPrimitive(id) as TextPrimitive).text).toBe("Text");
    expect(gui.element.querySelector('[data-role="text-editor"]')).toBeNull();
  });

  it("does nothing special when double-clicking a non-text primitive", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");

    const canvas = previewCanvas(gui);
    stubRect(canvas, RECT);
    firePointer(canvas, "dblclick", 960, 540);

    expect(gui.element.querySelector('[data-role="text-editor"]')).toBeNull();
  });
});

describe("preview — selection highlight overlay", () => {
  it("shows the highlight overlay only while a pickable primitive is selected", () => {
    const { gui } = makeGui();
    const overlay = gui.element.querySelector<HTMLElement>('[data-role="selection"]')!;
    expect(overlay.style.display).toBe("none");

    gui.addPrimitive("shape");
    expect(overlay.style.display).not.toBe("none");

    gui.select(null);
    expect(overlay.style.display).toBe("none");
  });

  it("keeps selection chrome out of the exported display list", () => {
    const { gui, renderer } = makeGui();
    gui.addPrimitive("shape");
    // The submitted list for the selected shape is exactly its own draw
    // commands (a single rect) — no extra selection-outline commands.
    expect(renderer.lastCommands).toHaveLength(1);
    expect(renderer.lastCommands[0].kind).toBe("rect");
  });
});

describe("properties panel — text field (Requirement 13.2)", () => {
  function textRow(gui: AuthoringGui): HTMLElement | null {
    const input = gui.element.querySelector<HTMLInputElement>('.vv-properties__body [data-field="text"]');
    return input ? (input.closest(".vv-prop") as HTMLElement) : null;
  }

  it("shows the text field for a text primitive and hides it for a shape", () => {
    const { gui } = makeGui();

    gui.addPrimitive("text");
    expect(textRow(gui)!.style.display).not.toBe("none");

    gui.addPrimitive("shape");
    expect(textRow(gui)!.style.display).toBe("none");
  });

  it("shows the text field for a code block", () => {
    const { gui } = makeGui();
    gui.addPrimitive("code");
    expect(textRow(gui)!.style.display).not.toBe("none");
  });

  it("commits an edit through controller.setText", () => {
    const { gui } = makeGui();
    gui.addPrimitive("text");
    const id = gui.selectedId()!;

    const input = gui.element.querySelector<HTMLInputElement>('.vv-properties__body [data-field="text"]')!;
    input.value = "From panel";
    input.dispatchEvent(new Event("change", { bubbles: true }));

    expect((gui.engine.getPrimitive(id) as TextPrimitive).text).toBe("From panel");
  });

  it("prefills the field with the selected primitive's current text", () => {
    const { gui } = makeGui();
    gui.addPrimitive("text");
    const input = gui.element.querySelector<HTMLInputElement>('.vv-properties__body [data-field="text"]')!;
    expect(input.value).toBe("Text");
  });
});
