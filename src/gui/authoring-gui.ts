// AuthoringGui: the top-level GUI that wires the panels to the SceneEngine.
//
// This class is the {@link GuiController}: it owns the view state (selection and
// preview playhead), implements every mutation by funneling through the injected
// `SceneEngine`, and orchestrates the panels (object, properties, timeline,
// header, preview). It builds the scene exclusively through `SceneEngine`
// mutators — the same API the `ProjectStore` deserializer uses — so a
// GUI-authored scene and a project-loaded scene construct identical engine
// objects (Requirement 13.5). No parallel scene model is kept.
//
// All dependencies are injected (engine, localization service, a renderer
// factory, and a version provider) so the GUI is unit-testable headlessly. The
// real Canvas2DRenderer + Tauri `app_version` defaults are wired in `main.ts`.

import type { AnimationSpec } from "@animation/index";
import { isErr } from "@core/index";
import { Canvas2DRenderer } from "@render/index";
import { SceneEngine } from "@engine/index";
import { LocalizationService } from "@l10n/index";
import type { LocalizedError, Result } from "@core/index";
import type { GuiController, PrimitiveKind } from "./controller";
import { el } from "./dom";
import { createPrimitive } from "./primitive-factory";
import { HeaderPanel } from "./header-panel";
import { ObjectPanel } from "./object-panel";
import { PreviewPanel, type RendererFactory } from "./preview-panel";
import { PropertiesPanel } from "./properties-panel";
import { TimelinePanel } from "./timeline-panel";
import { defaultVersionProvider, type VersionProvider } from "./version-provider";

/** Dependencies injected into the {@link AuthoringGui}. All are optional. */
export interface AuthoringGuiOptions {
  /** The scene engine the GUI authors into (defaults to a fresh engine). */
  engine?: SceneEngine;
  /** The localization service all text is resolved through (defaults to a fresh one). */
  localization?: LocalizationService;
  /**
   * Factory building the preview {@link Renderer} over the preview canvas.
   * Defaults to a real {@link Canvas2DRenderer} (the same class export uses).
   */
  rendererFactory?: RendererFactory;
  /** Resolver for the release version (defaults to the Tauri-backed provider). */
  versionProvider?: VersionProvider;
}

/** The default renderer factory: a Canvas 2D renderer over the preview canvas. */
const defaultRendererFactory: RendererFactory = (canvas) => new Canvas2DRenderer(canvas);

/**
 * The Authoring GUI. Construct it with optional injected dependencies, then call
 * {@link mount} to attach it to a host element.
 */
export class AuthoringGui implements GuiController {
  readonly engine: SceneEngine;
  readonly localization: LocalizationService;

  private readonly versionProvider: VersionProvider;
  private readonly header: HeaderPanel;
  private readonly objects: ObjectPanel;
  private readonly properties: PropertiesPanel;
  private readonly timeline: TimelinePanel;
  private readonly preview: PreviewPanel;
  private readonly rootEl: HTMLElement;

  private selection: string | null = null;
  private playhead = 0;
  private lastError: LocalizedError | null = null;

  constructor(options: AuthoringGuiOptions = {}) {
    this.engine = options.engine ?? new SceneEngine();
    this.localization = options.localization ?? new LocalizationService();
    this.versionProvider = options.versionProvider ?? defaultVersionProvider;
    const rendererFactory = options.rendererFactory ?? defaultRendererFactory;

    this.header = new HeaderPanel(this);
    this.objects = new ObjectPanel(this);
    this.properties = new PropertiesPanel(this);
    this.timeline = new TimelinePanel(this);
    this.preview = new PreviewPanel(this, rendererFactory);

    this.rootEl = el("div", { class: "vv-app" }, [
      this.header.root,
      el("div", { class: "vv-app__body" }, [
        this.objects.root,
        this.preview.root,
        this.properties.root,
      ]),
      this.timeline.root,
    ]);
  }

  /** The GUI's root element (for direct inspection in tests). */
  get element(): HTMLElement {
    return this.rootEl;
  }

  /** The live-preview surface (a real canvas). */
  get previewCanvas(): HTMLCanvasElement {
    return this.preview.canvas;
  }

  /**
   * Mount the GUI into `host`, replacing its contents, and kick off async
   * version resolution. Returns this instance for chaining.
   */
  mount(host: HTMLElement): this {
    host.replaceChildren(this.rootEl);
    void this.loadVersion();
    return this;
  }

  /** Resolve and display the release version (Requirement 2.3). */
  private async loadVersion(): Promise<void> {
    const version = await this.versionProvider();
    this.header.setVersion(version);
  }

  // --- GuiController: localization ---

  t(key: string, params?: Record<string, string>): string {
    return this.localization.t(key, params);
  }

  // --- GuiController: selection ---

  selectedId(): string | null {
    return this.selection;
  }

  select(id: string | null): void {
    this.selection = id;
    this.clearError();
    this.refresh();
  }

  // --- GuiController: object management (Requirement 13.1) ---

  addPrimitive(kind: PrimitiveKind): void {
    const primitive = createPrimitive(kind);
    this.engine.addPrimitive(null, primitive);
    this.selection = primitive.id;
    this.clearError();
    this.refresh();
  }

  removeSelected(): void {
    if (this.selection === null) {
      return;
    }
    this.engine.removePrimitive(this.selection);
    this.selection = null;
    this.clearError();
    this.refresh();
  }

  // --- GuiController: property editing (Requirements 13.2, 6.8) ---

  setOpacity(value: number): void {
    this.applyValidated(() =>
      this.selection === null ? null : this.engine.setOpacity(this.selection, value),
    );
  }

  setScale(value: number): void {
    this.applyValidated(() =>
      this.selection === null ? null : this.engine.setScale(this.selection, value),
    );
  }

  setRotation(value: number): void {
    if (this.selection !== null) {
      this.engine.setRotation(this.selection, value);
    }
    this.clearError();
    this.refresh();
  }

  setPosition(x: number, y: number): void {
    if (this.selection !== null && Number.isFinite(x) && Number.isFinite(y)) {
      this.engine.movePrimitive(this.selection, { x, y });
    }
    this.clearError();
    this.refresh();
  }

  setText(text: string): void {
    // The engine preserves the primitive id (TextPrimitive edited in place,
    // CodeBlock replaced with the same id), so the current selection stays valid.
    this.applyValidated(() =>
      this.selection === null ? null : this.engine.setText(this.selection, text),
    );
  }

  // --- GuiController: timeline authoring (Requirement 13.3) ---

  addAnimation(spec: AnimationSpec, duration: number): void {
    this.recordResult(this.engine.play(spec, duration));
    this.refresh();
  }

  addWait(seconds: number): void {
    this.recordResult(this.engine.wait(seconds));
    this.refresh();
  }

  cursor(): number {
    return this.playhead;
  }

  setCursor(t: number): void {
    const duration = this.engine.totalDuration();
    // Clamp into the valid [0, duration] range so the preview query never errors.
    this.playhead = Math.max(0, Math.min(Number.isFinite(t) ? t : 0, duration));
    // Only the preview and the timeline's playhead readout need updating.
    this.preview.render();
    this.timeline.refresh();
  }

  // --- GuiController: format + locale (Requirements 13.4, 3.4) ---

  setFormat(id: string): void {
    this.recordResult(this.engine.setActiveFormat(id));
    // A format change can shrink the duration view; keep the playhead in range.
    this.playhead = Math.max(0, Math.min(this.playhead, this.engine.totalDuration()));
    this.refresh();
  }

  setLocale(locale: string): void {
    this.localization.setLocale(locale);
    // Re-render every panel so all visible text switches locale (Requirement 3.4).
    this.refresh();
  }

  // --- GuiController: error surface ---

  currentErrorText(): string | null {
    return this.lastError === null ? null : this.localization.t(this.lastError.key, this.lastError.params);
  }

  refresh(): void {
    this.header.refresh();
    this.objects.refresh();
    this.properties.refresh();
    this.timeline.refresh();
    this.preview.refresh();
  }

  // --- internals ---

  /**
   * Run a validating setter that returns a Result (or `null` when there is no
   * selection), record any error for display, and refresh. On rejection the
   * engine retains the previous value (Requirement 6.8); the panels re-read the
   * retained value on refresh.
   */
  private applyValidated(run: () => Result<void, LocalizedError> | null): void {
    const result = run();
    if (result !== null) {
      this.recordResult(result);
    }
    this.refresh();
  }

  /** Record a Result's error (or clear the error on success). */
  private recordResult(result: Result<void, LocalizedError>): void {
    this.lastError = isErr(result) ? result.error : null;
  }

  /** Clear any recorded error. */
  private clearError(): void {
    this.lastError = null;
  }
}
