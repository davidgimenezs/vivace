import { describe, it, expect, beforeEach } from "vitest";
import type { CameraState, OutputFormat, RGBA } from "@core/index";
import type { DrawCommand } from "@render/index";
import type { Renderer, RenderTarget } from "@render/index";
import { SceneEngine } from "@engine/index";
import { LocalizationService } from "@l10n/index";
import { deserialize, serialize } from "@persistence/index";
import { AuthoringGui } from "@gui/index";
import type { VersionProvider } from "@gui/index";

// UI tests for the Authoring GUI (tasks 18.1–18.4). They drive the GUI through
// its injected dependencies — a fake Renderer that records its per-frame calls,
// a deterministic version provider, and real SceneEngine + LocalizationService —
// so the behavior is observable headlessly without a Tauri runtime or a real 2D
// canvas context. The fake renderer lets us assert preview re-rendering and the
// active-format aspect ratio (Requirements 12.2, 12.3) directly.

/** A recording fake {@link Renderer}: counts frames and keeps the last submit. */
class FakeRenderer implements Renderer {
  beginFrameCount = 0;
  submitCount = 0;
  endFrameCount = 0;
  lastFormat: OutputFormat | null = null;
  lastBackground: RGBA | null = null;
  lastCamera: CameraState | null = null;
  lastCommands: DrawCommand[] = [];

  constructor(private readonly canvas: HTMLCanvasElement) {}

  beginFrame(format: OutputFormat, camera: CameraState, background: RGBA): void {
    this.beginFrameCount += 1;
    this.lastFormat = format;
    this.lastCamera = camera;
    this.lastBackground = background;
    // Mirror Canvas2DRenderer: size the surface to the format resolution.
    this.canvas.width = format.width;
    this.canvas.height = format.height;
  }

  submit(commands: DrawCommand[]): void {
    this.submitCount += 1;
    this.lastCommands = commands;
  }

  endFrame(): void {
    this.endFrameCount += 1;
  }

  readPixels(): Uint8ClampedArray {
    return new Uint8ClampedArray(this.canvas.width * this.canvas.height * 4);
  }

  get target(): RenderTarget {
    return { width: this.canvas.width, height: this.canvas.height };
  }
}

/** Build a GUI over fresh dependencies, returning it plus the fake renderer. */
function makeGui(versionProvider?: VersionProvider) {
  let renderer!: FakeRenderer;
  const gui = new AuthoringGui({
    engine: new SceneEngine(),
    localization: new LocalizationService(),
    rendererFactory: (canvas) => {
      renderer = new FakeRenderer(canvas);
      return renderer;
    },
    versionProvider: versionProvider ?? (async () => "1.2.3"),
  });
  return { gui, renderer };
}

/** The preview canvas element from a mounted/constructed GUI. */
function previewCanvas(gui: AuthoringGui): HTMLCanvasElement {
  const canvas = gui.element.querySelector<HTMLCanvasElement>('[data-role="preview"]');
  if (!canvas) throw new Error("preview canvas not found");
  return canvas;
}

describe("AuthoringGui — live preview (Requirements 12.1–12.4)", () => {
  it("sizes the preview surface to the active output format aspect ratio (Req 12.2)", () => {
    const { gui } = makeGui();
    const canvas = previewCanvas(gui);

    // Default format is youtube_hd (1920x1080, 16:9).
    expect(canvas.width).toBe(1920);
    expect(canvas.height).toBe(1080);
    expect(canvas.style.aspectRatio.replace(/\s/g, "")).toBe("1920/1080");

    // Switching to the vertical format updates the surface aspect ratio.
    gui.setFormat("vertical_hd");
    expect(canvas.width).toBe(1080);
    expect(canvas.height).toBe(1920);
    expect(canvas.style.aspectRatio.replace(/\s/g, "")).toBe("1080/1920");
  });

  it("renders through the injected (shared) renderer at the active format (Req 12.4)", () => {
    const { renderer } = makeGui();
    // A frame was rendered during construction.
    expect(renderer.beginFrameCount).toBeGreaterThan(0);
    expect(renderer.lastFormat?.id).toBe("youtube_hd");
    expect(renderer.endFrameCount).toBe(renderer.beginFrameCount);
  });

  it("re-renders the preview when a primitive property changes (Req 12.3)", () => {
    const { gui, renderer } = makeGui();
    gui.addPrimitive("shape");
    const before = renderer.beginFrameCount;

    gui.setOpacity(0.5);

    expect(renderer.beginFrameCount).toBeGreaterThan(before);
  });

  it("re-renders the preview when the timeline position changes (Req 12.1)", () => {
    const { gui, renderer } = makeGui();
    gui.addPrimitive("shape");
    gui.addAnimation({ kind: "fadeIn", targetId: gui.selectedId()!, easing: "linear" }, 2);
    const before = renderer.beginFrameCount;

    gui.setCursor(1);

    expect(renderer.beginFrameCount).toBeGreaterThan(before);
    expect(gui.cursor()).toBe(1);
  });

  it("submits the resolved display list for the current cursor", () => {
    const { gui, renderer } = makeGui();
    gui.addPrimitive("shape");
    // A shape emits a rect command; the preview submits the resolved list.
    expect(renderer.lastCommands.some((c) => c.kind === "rect")).toBe(true);
  });
});

describe("AuthoringGui — object panel (Requirement 13.1)", () => {
  it("adds a primitive to the scene through the engine and selects it", () => {
    const { gui } = makeGui();
    gui.addPrimitive("text");

    const id = gui.selectedId();
    expect(id).not.toBeNull();
    expect(gui.engine.getPrimitive(id!)).toBeDefined();
    // The new primitive is a child of the scene root.
    expect(gui.engine.getScene().root.children).toHaveLength(1);
  });

  it("removes the selected primitive and clears the selection", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;

    gui.removeSelected();

    expect(gui.selectedId()).toBeNull();
    expect(gui.engine.getPrimitive(id)).toBeUndefined();
    expect(gui.engine.getScene().root.children).toHaveLength(0);
  });

  it("lists added primitives in the object panel DOM", () => {
    const { gui } = makeGui();
    gui.addPrimitive("text");
    gui.addPrimitive("shape");

    const items = gui.element.querySelectorAll(".vv-object__item");
    expect(items).toHaveLength(2);
  });
});

describe("AuthoringGui — properties panel (Requirements 13.2, 6.8)", () => {
  it("applies a valid opacity through the validating setter", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;

    gui.setOpacity(0.25);

    expect(gui.engine.getPrimitive(id)!.opacity).toBe(0.25);
    expect(gui.currentErrorText()).toBeNull();
  });

  it("rejects an out-of-range opacity, retains the previous value, and surfaces a localized error", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;
    const previous = gui.engine.getPrimitive(id)!.opacity;

    gui.setOpacity(5);

    // Previous value retained (Req 6.8).
    expect(gui.engine.getPrimitive(id)!.opacity).toBe(previous);
    // A localized, non-key error message is surfaced (Req 13.2).
    const errorText = gui.currentErrorText();
    expect(errorText).not.toBeNull();
    expect(errorText).toBe(
      gui.localization.t("error.attribute.invalid", { attribute: "opacity", value: "5" }),
    );
    // And it is shown in the properties panel DOM.
    const errorEl = gui.element.querySelector<HTMLElement>('[data-role="error"]');
    expect(errorEl?.textContent).toBe(errorText);
  });

  it("rejects an out-of-range scale, retaining the previous value", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;

    gui.setScale(0); // <= 0 is rejected

    expect(gui.engine.getPrimitive(id)!.scale).toBe(1);
    expect(gui.currentErrorText()).not.toBeNull();
  });

  it("normalizes rotation through setRotation", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;

    gui.setRotation(450);

    expect(gui.engine.getPrimitive(id)!.rotation).toBe(90);
  });

  it("moves the selected primitive through movePrimitive", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;

    gui.setPosition(2, -3);

    expect(gui.engine.getPrimitive(id)!.position).toEqual({ x: 2, y: -3 });
  });
});

describe("AuthoringGui — timeline panel (Requirement 13.3)", () => {
  it("schedules an animation at the cursor and advances the duration", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    const id = gui.selectedId()!;

    gui.addAnimation({ kind: "fadeIn", targetId: id, easing: "linear" }, 1.5);

    const timeline = gui.engine.getScene().timeline;
    expect(timeline.entries).toHaveLength(1);
    expect(timeline.entries[0].startTime).toBe(0);
    expect(timeline.entries[0].duration).toBe(1.5);
    expect(gui.engine.totalDuration()).toBe(1.5);
  });

  it("advances the cursor on a wait without adding an entry", () => {
    const { gui } = makeGui();
    gui.addWait(2);
    expect(gui.engine.getScene().timeline.entries).toHaveLength(0);
    expect(gui.engine.getScene().timeline.cursor).toBe(2);
  });

  it("rejects a negative duration with a localized error", () => {
    const { gui } = makeGui();
    gui.addPrimitive("shape");
    gui.addAnimation({ kind: "fadeIn", targetId: gui.selectedId()!, easing: "linear" }, -1);

    expect(gui.engine.getScene().timeline.entries).toHaveLength(0);
    expect(gui.currentErrorText()).not.toBeNull();
  });
});

describe("AuthoringGui — format selector (Requirement 13.4, 5.7)", () => {
  it("switches the active format through the validating setter", () => {
    const { gui } = makeGui();
    gui.setFormat("square_hd");
    expect(gui.engine.activeFormat().id).toBe("square_hd");
    expect(gui.currentErrorText()).toBeNull();
  });

  it("rejects an undefined format id, leaving the active format unchanged", () => {
    const { gui } = makeGui();
    gui.setFormat("does_not_exist");
    expect(gui.engine.activeFormat().id).toBe("youtube_hd");
    expect(gui.currentErrorText()).not.toBeNull();
  });
});

describe("AuthoringGui — identical construction (Requirement 13.5)", () => {
  it("builds a scene that round-trips identically through the ProjectStore", () => {
    const { gui } = makeGui();
    gui.addPrimitive("text");
    const textId = gui.selectedId()!;
    gui.setPosition(1, 2);
    gui.setOpacity(0.5);
    gui.addPrimitive("shape");
    gui.addAnimation({ kind: "fadeIn", targetId: textId, easing: "easeIn" }, 1);

    // Serializing the GUI-authored scene and reconstructing it yields an
    // equivalent object graph: GUI authoring and project loading both build the
    // very same SceneEngine objects.
    const json = serialize(gui.engine.getScene());
    const restored = deserialize(json);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(serialize(restored.value)).toBe(json);
    }
  });
});

describe("AuthoringGui — localization (Requirements 3.4, 3.5, 15.5)", () => {
  it("renders the CPF attribution through the localization service", () => {
    const { gui } = makeGui();
    const attribution = gui.element.querySelector<HTMLElement>('[data-role="attribution"]');
    expect(attribution?.textContent).toBe("Club de Programación FIUNA");
  });

  it("re-renders visible text when the locale changes without rebuilding the GUI", () => {
    const { gui } = makeGui();
    // English panel titles.
    expect(gui.element.textContent).toContain("Objects");

    gui.setLocale("es");

    // Spanish panel titles after the locale switch (Req 3.4).
    expect(gui.element.textContent).toContain("Objetos");
    expect(gui.element.textContent).not.toContain("Objects");
    expect(gui.localization.locale()).toBe("es");
  });
});

describe("AuthoringGui — version display (Requirement 2.3)", () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
  });

  it("displays the release version from the injected provider via the app.version key", async () => {
    const { gui } = makeGui(async () => "9.8.7");
    gui.mount(host);

    // The provider resolves asynchronously; flush microtasks.
    await Promise.resolve();
    await Promise.resolve();

    const versionEl = gui.element.querySelector<HTMLElement>('[data-role="version"]');
    expect(versionEl?.textContent).toBe(gui.localization.t("app.version", { version: "9.8.7" }));
    expect(versionEl?.textContent).toContain("9.8.7");
  });
});
