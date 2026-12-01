// Authoring GUI: WebView panels (object, properties, timeline, format selector)
// and the live preview, all wired to the Scene Engine and Localization Service
// (tasks 18.1–18.4; Requirements 12, 13, 2.3, 3.4, 15.5).
//
// The public surface is the `AuthoringGui` class plus the injectable dependency
// types (renderer factory, version provider) and the controller contract. The
// GUI accepts injected dependencies (SceneEngine, LocalizationService, a
// Renderer factory, and a version provider) so it can be unit-tested headlessly;
// `main.ts` supplies the real Canvas2DRenderer + Tauri-backed version provider.

export { AuthoringGui } from "./authoring-gui";
export type { AuthoringGuiOptions } from "./authoring-gui";

export type { RendererFactory } from "./preview-panel";
export {
  defaultVersionProvider,
  FALLBACK_VERSION,
  type VersionProvider,
} from "./version-provider";

export {
  ANIMATION_KINDS,
  PRIMITIVE_KINDS,
  type AnimationKind,
  type GuiController,
  type PrimitiveKind,
} from "./controller";
