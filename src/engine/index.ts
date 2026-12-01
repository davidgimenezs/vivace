// Scene Engine: holds scene state, schedules the timeline, and computes the
// visual state of a Scene at any given time. Also hosts visual primitives,
// projection, output formats, layout modes, and the code block.
// Populated by later tasks (2.x, 6.x, 8.x, 10.x).

// Output format model: built-in formats, default format id, layout-mode
// derivation, and safe-zone computation (task 3.1).
export {
  BUILTIN_FORMATS,
  DEFAULT_FORMAT_ID,
  layoutModeFor,
  safeZone,
} from "./format";
export type { LayoutMode, SafeZone } from "./format";

// Visual primitive hierarchy: base Primitive plus Text, Shape, Arrow,
// Container, and the CodeBlock shell (task 6.1).
export {
  Primitive,
  TextPrimitive,
  ShapePrimitive,
  ArrowPrimitive,
  ContainerPrimitive,
  CodeBlock,
  DEFAULT_POSITION,
  DEFAULT_OPACITY,
  DEFAULT_SCALE,
  DEFAULT_ROTATION,
} from "./primitive";
export type {
  PrimitiveType,
  ShapeKind,
  PrimitiveOptions,
  TextOptions,
  ShapeOptions,
  ArrowOptions,
  ContainerOptions,
  CodeBlockOptions,
} from "./primitive";

// Code block tokenization, addressing, and color mapping (task 8.1).
export {
  SUPPORTED_LANGUAGES,
  isSupportedLanguage,
  tokenizeSource,
} from "./code-block";
export type {
  CodeLine,
  CodeToken,
  SupportedLanguage,
} from "./code-block";

// Timeline: the ordered schedule of animations within a scene. Provides
// scheduling (`play`/`wait`/`totalDuration`, task 10.1); `stateAt` state
// computation lives on the Scene Engine (task 10.5).
export { Timeline } from "./timeline";
export type { TimelineEntry } from "./timeline";

// Scene Engine: holds scene state and answers primitive-management,
// output-format, and timeline-authoring queries, and computes the resolved
// display list at a query time via `stateAt` (tasks 6.2, 6.6, 10.1, 10.5).
export { SceneEngine } from "./scene-engine";
export type { Scene } from "./scene-engine";

// Camera: controls the visible region of a scene through zoom and pan
// (task 12.1).
export { Camera } from "./camera";
