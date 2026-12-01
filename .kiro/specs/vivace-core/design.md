# Design Document

## Overview

`vivace-core` is the foundation of the new Vivace build: a portable, install-free desktop application that renders declarative, code-aware animations and exports them as video. This document describes the architecture, components, data models, and correctness properties for that foundation.

The foundation delivers an end-to-end vertical slice:

- A **Tauri 2** desktop shell that hosts a TypeScript engine and GUI, runs from a portable bundle, and bundles an **FFmpeg** sidecar for encoding.
- A **declarative scene + timeline engine** authored entirely through a **GUI** (no code, no command line).
- A **Renderer abstraction** with an **HTML Canvas 2D** implementation, designed so a CanvasKit / Skia-WASM backend can replace it later without touching the scene engine.
- A **resolution-independent logical-unit coordinate space** (fixed logical height of 9 units) with **multi-format output** (16:9, 9:16, 1:1), layout modes, and safe zones.
- **Internationalization** (English default/fallback + Spanish) resolved through text keys.
- **Project persistence** with a versioned, round-trippable file format.

The legacy Python project (`Vivace legacy/`) is the conceptual source of truth for the layered architecture, the logical-unit space (`LOGICAL_HEIGHT = 9.0`), the `Format` model, the `Camera` logical→pixel mapping, the `Mobject` transform model, the `Scene`/`Timeline` authoring loop, and the `CodeBlock` token model. None of its Python code is reused; this design re-expresses those ideas in TypeScript against a Canvas 2D backend.

### Design Principles

1. **Renderer independence.** The scene engine never references Canvas APIs. It produces a backend-agnostic display list; a `Renderer` implementation interprets it. Swapping backends means writing one new class.
2. **Pure core, impure shell.** Coordinate mapping, timeline scheduling, animation interpolation, layout resolution, and localization fallback are pure functions with no I/O. File access, FFmpeg, and window management live in the Tauri/Rust shell. This split makes the core property-testable and the shell thin.
3. **Format portability.** A scene is authored once in logical units and renders to any `Output_Format`; only the projection and layout mode change.
4. **Determinism.** Scene state at a time `t` is a pure function of the scene and `t`, independent of evaluation history. This enables scrubbing, live preview, and frame-exact export from the same code path.

### Scope Boundaries

In scope: shell/distribution, rendering abstraction + Canvas 2D backend, logical-unit space, multi-format output + layout, visual primitives, code block with syntax highlighting (C, C++, Java, Python), scene/timeline engine, basic animation system, camera, encoding, live preview, GUI authoring, persistence, dev tooling.

Explicitly deferred (later specs): semantic objects (Variable, Pointer, memory cell, call stack), language adapters / source parsing, the execution engine, course-content libraries.

## Architecture

### Process Topology

Tauri 2 splits the application into a **WebView frontend** (the TypeScript engine + GUI) and a **Rust core** (the native shell). The engine and rendering run in the WebView; privileged operations (file system, process spawning, reading bundled resources) run in Rust and are reached through Tauri's IPC commands and channels.

```mermaid
graph TB
    subgraph WebView["WebView Frontend (TypeScript)"]
        GUI["Authoring GUI<br/>(components, panels, controls)"]
        L10n["Localization Service"]
        SE["Scene Engine<br/>(Scene, Timeline, Primitives)"]
        AS["Animation System"]
        CAM["Camera"]
        PROJ["Projection<br/>(logical to pixel, pure)"]
        RAB["Renderer abstraction"]
        C2D["Canvas2DRenderer"]
        GUI --> SE
        GUI --> L10n
        SE --> AS
        SE --> RAB
        RAB --> C2D
        C2D --> PROJ
        CAM --> PROJ
    end

    subgraph Rust["Tauri Rust Core (native shell)"]
        CMD["IPC Commands"]
        FS["File System<br/>(project save/open)"]
        RES["Bundled Resource Loader"]
        ENC["Encoder Controller<br/>(FFmpeg sidecar)"]
    end

    subgraph Sidecar["Bundled Binaries"]
        FFMPEG["FFmpeg"]
    end

    GUI -- "invoke()" --> CMD
    CMD --> FS
    CMD --> RES
    CMD --> ENC
    ENC -- "raw RGBA frames via stdin" --> FFMPEG
    FFMPEG -- "MP4 / WebM" --> FS
```

### Layered Model

The engine follows the legacy layered architecture, reduced to the foundation's scope:

```mermaid
graph LR
    A["Authoring Layer<br/>(GUI + Project I/O)"] --> B["Scene Engine<br/>(Scene, Timeline, Primitives)"]
    B --> C["Animation System"]
    B --> D["Camera"]
    B --> E["Rendering Layer<br/>(Renderer abstraction + Canvas2D)"]
    E --> F["Encoding Pipeline<br/>(frame capture to FFmpeg)"]
    G["Localization Service"] -.-> A
    G -.-> B
    G -.-> F
```

| Layer | Responsibility | Key modules |
| --- | --- | --- |
| Application Shell | Window, startup, bundled-resource access, distribution | Tauri Rust core, `bootstrap` |
| Authoring | GUI controls; build scenes; save/open projects | `gui/*`, `ProjectStore` |
| Scene Engine | Hold scene state; schedule timeline; compute state at `t` | `Scene`, `Timeline`, `Primitive` |
| Animation System | Interpolate primitive attributes over time | `Animation`, `Easing` |
| Camera | Visible region; zoom/pan | `Camera` |
| Rendering | Backend-agnostic draw via abstraction | `Renderer`, `Canvas2DRenderer`, `Projection` |
| Encoding | Capture frames; drive FFmpeg | `FrameSource`, `EncoderController` (Rust) |
| Localization | Resolve text keys to active locale w/ fallback | `LocalizationService` |

### Rendering and Export Data Flow

```mermaid
sequenceDiagram
    participant GUI
    participant Scene as Scene Engine
    participant Anim as Animation System
    participant R as Renderer (Canvas2D)
    participant Rust as Rust Core
    participant FF as FFmpeg

    Note over GUI,R: Live preview (per timeline position)
    GUI->>Scene: stateAt(t)
    Scene->>Anim: evaluate entries at t
    Anim-->>Scene: resolved primitive snapshots
    Scene-->>R: display list (logical units)
    R->>R: project logical to pixel, draw to canvas
    R-->>GUI: on-screen frame

    Note over GUI,FF: Export
    GUI->>Scene: totalDuration, frameCount = round(dur * fps)
    loop each frame index
        GUI->>Scene: stateAt(frameIndex / fps)
        Scene-->>R: display list
        R->>R: draw to OffscreenCanvas, read RGBA
        R->>Rust: send frame bytes (channel)
        Rust->>FF: write RGBA to stdin
    end
    Rust->>FF: close stdin, await exit
    FF-->>Rust: MP4 / WebM file
    Rust-->>GUI: output path | localized error
```

## Components and Interfaces

### Projection (pure coordinate mapping)

`Projection` isolates the logical→pixel math required by Requirements 4 and 10. It is a pure module so it can be exhaustively property-tested independently of any canvas.

```typescript
interface Vec2 { x: number; y: number; }

interface OutputFormat {
  id: string;        // e.g. "youtube_hd"
  width: number;     // pixels
  height: number;    // pixels
  fps: number;
}

interface CameraState {
  zoom: number;      // 1.0 = unscaled
  center: Vec2;      // logical-space point the frame is centered on
}

const LOGICAL_HEIGHT = 9.0;

// Logical width derived from aspect ratio (Req 4.2).
function logicalWidth(fmt: OutputFormat): number {
  return LOGICAL_HEIGHT * (fmt.width / fmt.height);
}

// Base scale: pixels per logical unit at zoom 1.0 (Req 4.3).
function pixelsPerUnit(fmt: OutputFormat): number {
  return fmt.height / LOGICAL_HEIGHT;
}

// Logical -> pixel. Origin maps to frame center; +y is up in logical space
// and flipped to pixel space (+y down). Camera applies zoom + center offset.
function logicalToPixel(p: Vec2, fmt: OutputFormat, cam: CameraState): Vec2 {
  const ppu = pixelsPerUnit(fmt) * cam.zoom;
  return {
    x: (p.x - cam.center.x) * ppu + fmt.width / 2,
    y: -(p.y - cam.center.y) * ppu + fmt.height / 2,
  };
}
```

At the default camera (`zoom = 1`, `center = origin`) this reduces to the uniform scale `height / 9` applied to both axes, with the origin at `(width/2, height/2)` — exactly Requirements 4.3 and 4.5.

### Renderer Abstraction

The renderer consumes a backend-agnostic display list plus a format and camera, and draws to a surface. The scene engine depends only on this interface.

```typescript
// Backend-agnostic draw commands, all coordinates in LOGICAL units.
type DrawCommand =
  | { kind: "text"; pos: Vec2; text: string; sizeUnits: number; color: RGBA;
      fontFamily: string; bold: boolean; italic: boolean; align: "center" }
  | { kind: "rect"; pos: Vec2; widthUnits: number; heightUnits: number;
      fill: RGBA | null; stroke: Stroke | null; rotationDeg: number }
  | { kind: "ellipse"; pos: Vec2; rxUnits: number; ryUnits: number;
      fill: RGBA | null; stroke: Stroke | null }
  | { kind: "path"; points: Vec2[]; closed: boolean;
      fill: RGBA | null; stroke: Stroke | null }
  | { kind: "arrow"; from: Vec2; to: Vec2; stroke: Stroke; headSizeUnits: number };

interface RGBA { r: number; g: number; b: number; a: number; } // a in [0,1]
interface Stroke { color: RGBA; widthUnits: number; }

interface RenderTarget {
  readonly width: number;   // pixels
  readonly height: number;  // pixels
}

interface Renderer {
  // Begin a frame: clear to background, bind format + camera for projection.
  beginFrame(format: OutputFormat, camera: CameraState, background: RGBA): void;
  // Draw a resolved display list (logical units). The renderer projects.
  submit(commands: DrawCommand[]): void;
  // Finish the frame. For on-screen, presents; for offscreen, no-op.
  endFrame(): void;
  // Read back the current frame as RGBA8888 pixels (for export).
  readPixels(): Uint8ClampedArray;
  readonly target: RenderTarget;
}
```

`Canvas2DRenderer implements Renderer`:

- Wraps an `HTMLCanvasElement` (preview) or `OffscreenCanvas` (export).
- `beginFrame` resizes the canvas to `format.width × format.height`, clears to `background`, and stores `(format, camera)`.
- `submit` translates each `DrawCommand` to Canvas 2D calls, mapping every logical coordinate through `logicalToPixel` and every logical length through `length × pixelsPerUnit(format) × camera.zoom`. Opacity is applied via `globalAlpha`; rotation via `rotate` around the projected position.
- `readPixels` calls `getImageData` and returns the RGBA buffer.

Because all primitives emit `DrawCommand`s and never call canvas APIs, a future `CanvasKitRenderer` only needs to reinterpret the same commands (Requirement 12.4 / renderer-independence goal).

### Scene Engine

```typescript
interface Scene {
  id: string;
  background: RGBA;
  activeFormatId: string;          // default "youtube_hd" (Req 5.6)
  root: ContainerPrimitive;        // scene-root group; all primitives are children
  timeline: Timeline;
}

class SceneEngine {
  // primitive management (Req 6)
  addPrimitive(parentId: string | null, p: Primitive): void;
  removePrimitive(id: string): void;
  getPrimitive(id: string): Primitive | undefined;

  // attribute setters with validation (Req 6.5, 6.8)
  setOpacity(id: string, opacity: number): Result<void, LocalizedError>;
  setScale(id: string, scale: number): Result<void, LocalizedError>;
  setRotation(id: string, deg: number): void;     // normalized into [0,360)
  movePrimitive(id: string, pos: Vec2): void;       // container translates children (Req 6.4)

  // format + layout (Req 5)
  setActiveFormat(formatId: string): Result<void, LocalizedError>;
  activeFormat(): OutputFormat;
  layoutMode(): LayoutMode;                          // derived from orientation
  safeZone(): SafeZone;                              // central 80% (Req 5.4)

  // timeline authoring (Req 8)
  play(spec: AnimationSpec): Result<void, LocalizedError>;
  wait(seconds: number): Result<void, LocalizedError>;
  totalDuration(): number;                           // Req 8.5

  // state computation (Req 8.6, 9)
  stateAt(t: number): Result<DisplayList, LocalizedError>;
}
```

`DisplayList` is the resolved set of `DrawCommand`s for a given time, produced by walking the primitive tree, applying the timeline's animation contributions, and converting each primitive to its draw commands.

#### Timeline

```typescript
interface TimelineEntry {
  id: string;
  spec: AnimationSpec;   // self-contained: target id, start values, target values, easing
  startTime: number;     // seconds, >= 0 (Req 8.1)
  duration: number;      // seconds, > 0 for scheduled animations
}

class Timeline {
  entries: TimelineEntry[];
  cursor: number;        // current authoring position, seconds (Req 8.2, init 0)
}
```

`play` appends an entry with `startTime = cursor`, then advances `cursor += duration` (Req 8.3). `wait` advances `cursor += seconds` without adding an entry (Req 8.4). `totalDuration` is `max(entry.startTime + entry.duration)` or `0` when empty (Req 8.5). Negative durations are rejected, leaving timeline and cursor unchanged (Req 8.8).

`stateAt(t)` (Req 8.6, 8.7):
1. Reject `t < 0` or `t > totalDuration` with a localized out-of-range error.
2. Start from each primitive's authored base state (a fresh snapshot).
3. For each entry in `startTime` order: let `end = startTime + duration`. If `t >= end`, apply the animation's completed state; else if `startTime <= t < end`, apply its interpolated state; else leave unaffected.
4. Emit the display list from the resulting snapshots.

Because step 2 always restarts from base state and each animation is a pure function of `t`, evaluation is deterministic and order/history independent (Req 9.5).

### Animation System

```typescript
type EasingFn = (t: number) => number; // [0,1] -> [0,1], f(0)=0, f(1)=1 (Req 9.6)

const Easing = {
  linear: (t: number) => t,
  easeIn: (t: number) => t * t,
  easeOut: (t: number) => 1 - (1 - t) ** 2,
  easeInOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
};

type AnimationSpec =
  | { kind: "fadeIn"; targetId: string; easing: EasingName }
  | { kind: "fadeOut"; targetId: string; easing: EasingName }
  | { kind: "move"; targetId: string; from: Vec2; to: Vec2; easing: EasingName }
  | { kind: "scale"; targetId: string; from: number; to: number; easing: EasingName }
  | { kind: "rotate"; targetId: string; fromDeg: number; toDeg: number; easing: EasingName }
  | { kind: "highlight"; targetId: string; easing: EasingName };

// Pure evaluation: given a spec, the target's base snapshot, and progress in [0,1],
// return the attribute overrides this animation contributes.
function evaluate(spec: AnimationSpec, base: PrimitiveState, alpha: number): Partial<PrimitiveState>;
```

- `FadeIn`: opacity `0 → base.opacity`. `FadeOut`: opacity `base.opacity → 0`. `Move`: position `from → to`. `Scale`: scale `from → to`. `Rotate`: rotation `fromDeg → toDeg`. `Highlight`: transient emphasis that returns to the start state at the end (`alpha = 0` and `alpha = 1` both yield the base state; peak emphasis at the midpoint) (Req 9.1).
- At `alpha = 0` (start time) animated attributes are set to start values; at `alpha = 1` (end time) to target values; non-animated attributes are untouched (Req 9.2, 9.3).
- Strictly between, each animated attribute is `lerp(start, target, easing(progress))` where `progress = (t - start) / (end - start)` (Req 9.4).

### Camera

```typescript
class Camera {
  private state: CameraState = { zoom: 1.0, center: { x: 0, y: 0 } }; // Req 10.4

  zoomTo(factor: number): Result<void, LocalizedError>; // accept [0.01, 100]; reject otherwise (Req 10.2, 10.5)
  panTo(center: Vec2): void;                              // preserves zoom (Req 10.3)
  snapshot(): CameraState;
}
```

The camera only holds state; the actual scaling/centering is performed by `logicalToPixel` in `Projection`, shared with the renderer. `zoomTo` rejects values `<= 0` or outside `[0.01, 100]` and preserves the previous zoom; `100.0` is accepted (Req 10.5).

### Code Block

```typescript
const SUPPORTED_LANGUAGES = ["c", "cpp", "java", "python"] as const;

interface CodeToken { lineIndex: number; tokenIndex: number; text: string; color: RGBA; }
interface CodeLine { index: number; tokens: CodeToken[]; }

class CodeBlock extends Primitive {
  readonly source: string;        // preserved verbatim (Req 7.6)
  readonly language: string;
  readonly lines: CodeLine[];

  lineCount(): number;
  getLine(index: number): Result<CodeLine, LocalizedError>;       // Req 7.3, 7.7
  getToken(line: number, token: number): Result<CodeToken, LocalizedError>; // Req 7.4, 7.7
}
```

- Tokenization uses a TypeScript syntax-highlighting library (see Testing Strategy) for the supported set `{C, C++, Java, Python}`; an unsupported language identifier produces a single-color plain-text rendering while still exposing addressable lines/tokens (Req 7.5).
- Lines are split on newlines and indexed `0..lineCount-1` top-to-bottom; tokens within a line are indexed `0..n-1` left-to-right (Req 7.3, 7.4).
- The original source — including line breaks and indentation — is retained exactly (Req 7.6).
- Empty source yields exactly one line (index 0) with zero tokens; any token request on it, or any line index other than 0, returns a localized out-of-range error (Req 7.8).
- Out-of-range line/token requests return a localized error and never mutate content (Req 7.7).

### Localization Service

```typescript
type Locale = "en" | "es";
const SUPPORTED_LOCALES: Locale[] = ["en", "es"];
const FALLBACK_LOCALE: Locale = "en"; // Req 3.2

class LocalizationService {
  private active: Locale = "en";
  private bundles: Record<Locale, Record<string, string>>;

  setLocale(requested: string): void; // unsupported -> "en" + warning (Req 3.7)
  t(key: string, params?: Record<string, string>): string; // Req 3.3, 3.5, 3.6
}
```

Resolution order for `t(key)`: active locale → English fallback → if absent in both, return the literal `key` identifier and record a localized warning (Req 3.3, 3.6). Every user-facing string is produced through `t(key)` rather than a hard-coded literal (Req 3.5). A locale change re-renders visible text without restart (Req 3.4 — implemented as a reactive store the GUI subscribes to).

### Application Shell (Tauri Core)

Rust-side IPC commands expose the privileged operations the WebView cannot perform directly:

```rust
// Conceptual command surface (Tauri).
#[tauri::command] fn read_bundled_resource(rel_path: String) -> Result<Vec<u8>, ShellError>;
#[tauri::command] fn save_project(path: String, json: String) -> Result<(), ShellError>;
#[tauri::command] fn open_project(path: String) -> Result<String, ShellError>;
#[tauri::command] fn app_version() -> String; // from bundle metadata (Req 2.3)
// Encoding uses a streaming channel rather than a single command (see Encoding Pipeline).
```

Startup sequence (Requirement 1):
1. Rust core loads required bundled resources (locale bundles, FFmpeg sidecar metadata, fonts).
2. If a required resource is missing/unreadable, attempt to surface a localized error identifying the resource, then halt without opening the GUI (Req 1.6, 1.7).
3. Otherwise present the WebView with the Authoring GUI ready for input (target < 10 s, Req 1.3).

The bundle is fully self-contained: the WebView assets, locale bundles, fonts, and the FFmpeg sidecar all ship inside it; no network or separately installed runtime is required (Req 1.4). The app runs from a portable bundle without installation or elevation (Req 1.2).

### Encoding Pipeline

Frame capture happens in the WebView (only it can read the canvas); FFmpeg runs as a Rust-managed sidecar.

```mermaid
sequenceDiagram
    participant GUI
    participant R as Canvas2DRenderer (Offscreen)
    participant Ch as Tauri Channel
    participant Enc as EncoderController (Rust)
    participant FF as FFmpeg sidecar

    GUI->>Enc: startExport(format, container, frameCount)
    Enc->>FF: spawn (rawvideo RGBA in -> mp4/webm out)
    loop frameIndex in 0..frameCount
        GUI->>R: render stateAt(frameIndex / fps)
        R-->>GUI: RGBA bytes
        GUI->>Ch: sendFrame(bytes)
        Ch->>Enc: frame
        Enc->>FF: write to stdin
    end
    GUI->>Enc: finishExport()
    Enc->>FF: close stdin, await exit
    alt success
        FF-->>Enc: file written
        Enc-->>GUI: outputPath (Req 11.5)
    else failure / early termination
        Enc-->>GUI: localized encoding-failure error (Req 11.6, 11.8)
    end
```

- Frame count = `round(totalDuration × fps)` (Req 11.3); rendered at the active format's resolution and fps (Req 11.1, 11.2).
- Container formats: MP4 (`libx264`/`yuv420p`) and WebM (`libvpx-vp9`) (Req 11.4).
- Zero-duration scenes are rejected before spawning FFmpeg with a localized "no content to export" error (Req 11.7).
- Any FFmpeg failure or early termination yields a localized failure message and no output path (Req 11.6, 11.8).

### Authoring GUI

A component-based WebView UI with panels mirroring the legacy GUI (hierarchy, canvas/preview, properties, timeline, format selector):

- **Object panel:** add/select/remove primitives (Req 13.1).
- **Properties panel:** edit position, opacity, scale, rotation of the selected primitive via controls that call the validating setters (Req 13.2).
- **Timeline panel:** add animations and set durations (Req 13.3).
- **Format selector:** choose the active `Output_Format` (Req 13.4).
- **Live preview:** renders `stateAt(cursor)` through the same `Renderer` used for export, at the active format aspect ratio, updating on property changes (Req 12).

The GUI builds the very same `SceneEngine` objects whether authored interactively or loaded from a project file (Req 13.5) — both paths funnel through `SceneEngine` mutators / the `ProjectStore` deserializer, which constructs identical object graphs.

### Persistence (ProjectStore)

```typescript
const SCHEMA_VERSION = 1;

interface ProjectFile {
  schemaVersion: number;          // Req 14.5
  scene: SerializedScene;         // primitives tree + timeline + activeFormatId + background
}

class ProjectStore {
  serialize(scene: Scene): string;                 // Scene -> JSON (Req 14.1)
  deserialize(json: string): Result<Scene, LocalizedError>; // JSON -> Scene (Req 14.2, 14.4)
}
```

Serialization is a total, reversible mapping over all authorable scene state, giving the round-trip equivalence in Req 14.3. Malformed/unparseable files return a localized error identifying the file and leave the current scene unchanged (Req 14.4).

## Data Models

### Core Value Types

```typescript
interface Vec2 { x: number; y: number; }
interface RGBA { r: number; g: number; b: number; a: number; } // r,g,b in 0..255; a in 0..1

interface PrimitiveState {
  position: Vec2;   // logical units
  opacity: number;  // [0.0, 1.0]
  scale: number;    // (0.0, 1000.0]
  rotation: number; // degrees, [0.0, 360.0)
}
```

### Primitive Hierarchy

```mermaid
classDiagram
    class Primitive {
        +string id
        +PrimitiveType type
        +Vec2 position
        +number opacity
        +number scale
        +number rotation
        +toDrawCommands(base) DrawCommand[]
    }
    class TextPrimitive { +string text; +number sizeUnits; +RGBA color; +string fontFamily }
    class ShapePrimitive { +ShapeKind kind; +RGBA fill; +Stroke stroke; +size }
    class ArrowPrimitive { +Vec2 fromOffset; +Vec2 toOffset; +Stroke stroke }
    class ContainerPrimitive { +Primitive[] children }
    class CodeBlock { +string source; +string language; +CodeLine[] lines }
    Primitive <|-- TextPrimitive
    Primitive <|-- ShapePrimitive
    Primitive <|-- ArrowPrimitive
    Primitive <|-- ContainerPrimitive
    Primitive <|-- CodeBlock
    ContainerPrimitive o-- Primitive : children
```

**Defaults on add** (Req 6.6): `position = origin (0,0)`, `opacity = 1.0`, `scale = 1.0`, `rotation = 0.0`.

**Attribute ranges** (Req 6.5, 6.8): `opacity ∈ [0.0, 1.0]`; `scale ∈ (0.0, 1000.0]` where `0.0` is rejected but a primitive may render invisibly at very small scale — note the requirement: a scale factor of `0.0` renders invisibly *without error* per 6.5, while *setting* a scale `<= 0.0` is rejected per 6.8. The model reconciles this by treating `0.0` as a valid *rendered* value reached only via animation interpolation endpoints, while the GUI/`setScale` mutator rejects user-supplied values `<= 0.0`; `rotation` is stored normalized into `[0.0, 360.0)`.

**Container translation** (Req 6.4): moving a container by `Δ` translates every descendant by the same `Δ`, preserving each child's logical offset from the container.

### Output Format Model

```typescript
const BUILTIN_FORMATS: OutputFormat[] = [
  { id: "youtube_hd",     width: 1920, height: 1080, fps: 60 }, // 16:9, default (Req 5.1, 5.6)
  { id: "vertical_hd",    width: 1080, height: 1920, fps: 30 }, // 9:16  (Req 5.1)
  { id: "square_hd",      width: 1080, height: 1080, fps: 30 }, // 1:1   (Req 5.1)
];

type LayoutMode = "horizontal" | "vertical";

// Orientation -> layout mode (Req 5.3, 5.5)
function layoutModeFor(fmt: OutputFormat): LayoutMode {
  return fmt.height > fmt.width ? "vertical" : "horizontal";
}

interface SafeZone { x: number; y: number; width: number; height: number; } // pixels, central 80% (Req 5.4)
```

A vertical format exposes only the vertical layout mode; landscape and square expose only horizontal (Req 5.3, 5.5). Selecting an undefined format id is rejected, the active format is unchanged, and a localized error lists the available ids (Req 5.7).

### Timeline & Animation Model

```typescript
interface SerializedScene {
  background: RGBA;
  activeFormatId: string;
  root: SerializedPrimitive;       // recursive
  timeline: TimelineEntry[];
  cursor: number;
}
```

`TimelineEntry` and `AnimationSpec` are as defined under the Scene Engine / Animation System. Each `AnimationSpec` is self-contained (carries its own start and target values), which is what makes `stateAt` order-independent.

### Localization Model

```typescript
// Resource bundle per locale: text key -> localized string.
type LocaleBundle = Record<string, string>;
// en.json is authoritative for the full key set (fallback source).
```

### Error Model

```typescript
interface LocalizedError {
  key: string;                       // text key for the message
  params?: Record<string, string>;  // interpolation values (e.g. invalid attribute, available ids)
  // Resolved to the active locale for display via LocalizationService.t(key, params).
}

type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
```

Every user-facing error carries a text key (not a literal), so all error messages are localizable (Req 3.5) and consistent with the fallback rules.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The foundation has a large pure-logic surface (coordinate projection, timeline scheduling, animation interpolation, layout/safe-zone derivation, localization fallback, code-block addressing, frame-count math, and serialization). These are ideal for property-based testing. Infrastructure, packaging, FFmpeg integration, and GUI/UI behaviors are not property-tested here; they are covered by the unit, integration, and smoke tests described in the Testing Strategy.

The properties below were derived from the prework analysis, with redundant criteria consolidated so each property provides unique validation value.

### Property 1: Projection correctness under format and camera

*For any* logical-space point, any Output_Format, and any valid camera state (zoom in [0.01, 100], any center), `logicalToPixel(p, fmt, cam)` equals `((p.x - cam.center.x) · ppu + fmt.width/2, -(p.y - cam.center.y) · ppu + fmt.height/2)` where `ppu = (fmt.height / 9) · cam.zoom`; in particular, at the default camera the logical origin maps to `(fmt.width/2, fmt.height/2)` and the same uniform scale `fmt.height/9` applies to both axes.

**Validates: Requirements 4.1, 4.3, 4.5, 10.1, 10.2, 10.3**

### Property 2: Logical width from aspect ratio

*For any* Output_Format, the computed logical width equals `9 · (fmt.width / fmt.height)` while the logical height remains 9.

**Validates: Requirements 4.2**

### Property 3: Resolution independence at equal aspect ratio

*For any* logical-space point and *any two* Output_Formats that share the same aspect ratio (even with different resolutions), the ratio of the projected pixel-x to frame width and the ratio of the projected pixel-y to frame height are identical across the two formats.

**Validates: Requirements 4.4**

### Property 4: Orientation determines exactly one layout mode

*For any* Output_Format, the exposed Layout_Mode is `vertical` when pixel height exceeds pixel width and `horizontal` otherwise, and exactly one layout mode is exposed (the other is never exposed).

**Validates: Requirements 5.3, 5.5**

### Property 5: Safe zone is the centered central 80%

*For any* Output_Format, the Safe_Zone width equals `0.8 · fmt.width`, its height equals `0.8 · fmt.height`, and it is centered in the frame (its left inset equals its right inset and its top inset equals its bottom inset).

**Validates: Requirements 5.4**

### Property 6: Selecting an undefined format is rejected and inert

*For any* format identifier not present in the defined format set, `setActiveFormat` returns a localized error and leaves the currently active Output_Format unchanged.

**Validates: Requirements 5.7**

### Property 7: Primitive membership in rendered frames

*For any* sequence of add and remove operations, a Visual_Primitive appears in the rendered display list if and only if it has been added to the Scene and not subsequently removed.

**Validates: Requirements 6.2, 6.7**

### Property 8: Default attributes on add

*For any* newly added Visual_Primitive, its position equals the Logical_Unit_Space origin, its opacity equals 1.0, its scale equals 1.0, and its rotation equals 0.0 degrees.

**Validates: Requirements 6.6**

### Property 9: Container translation preserves child offsets

*For any* Container with any set of child Visual_Primitives and *any* logical translation, after moving the Container every child's logical-space offset relative to the Container is unchanged (equivalently, each child is translated by the same vector as the Container).

**Validates: Requirements 6.4**

### Property 10: Invalid attribute writes are rejected and non-destructive

*For any* opacity value outside [0.0, 1.0] or scale value at or below 0.0 or above 1000.0, the set operation returns a localized error identifying the invalid attribute and the primitive retains its previous attribute value.

**Validates: Requirements 6.8**

### Property 11: Code block source is preserved verbatim

*For any* source string and any language identifier, reconstructing the text from the Code_Block's lines and tokens (in order) reproduces the original source exactly, including line breaks and indentation.

**Validates: Requirements 7.6**

### Property 12: Code block addressing is well-formed for any language

*For any* source string and *any* language identifier (supported or not), the Code_Block exposes exactly `numberOfNewlines + 1` lines indexed contiguously `0..lineCount-1` top-to-bottom, and within each line tokens are indexed contiguously `0..n-1` left-to-right; unsupported languages still expose this addressing while rendering as plain text.

**Validates: Requirements 7.3, 7.4, 7.5**

### Property 13: Out-of-range and empty code block requests error without mutation

*For any* Code_Block and *any* line index or token position outside its addressable range — including any token request on the single line of an empty Code_Block and any line index other than 0 for empty source — the request returns a localized error and leaves the Code_Block content unchanged.

**Validates: Requirements 7.7, 7.8**

### Property 14: Timeline scheduling places entries and advances the cursor

*For any* sequence of `play` and `wait` operations with non-negative durations starting from a fresh Timeline, each `play` adds exactly one entry whose start time equals the cursor position immediately before it and then advances the cursor by the animation duration; each `wait` advances the cursor by its duration and adds no entry; and every entry's start time is greater than or equal to 0.

**Validates: Requirements 8.1, 8.3, 8.4**

### Property 15: Total duration is the latest end time

*For any* Timeline, the total Scene duration equals the maximum of `startTime + duration` over all entries, or 0 when the Timeline has no entries.

**Validates: Requirements 8.5**

### Property 16: State-at classifies every animation by query time

*For any* Timeline and *any* query time `t` in `[0, totalDuration]`, every entry whose end time is at or before `t` is applied in its completed state, every entry whose start time is at or before `t` and whose end time is after `t` is applied in its interpolated state, and every entry whose start time is after `t` leaves its target unaffected.

**Validates: Requirements 8.6**

### Property 17: Out-of-range state queries are rejected

*For any* query time less than 0 or greater than the total Scene duration, `stateAt` returns a localized error indicating the time is outside the Scene duration.

**Validates: Requirements 8.7**

### Property 18: Negative durations are rejected and inert

*For any* negative wait duration or animation duration, the schedule operation is rejected, no entry is added to the Timeline, the current Timeline position is unchanged, and a localized invalid-duration error is returned.

**Validates: Requirements 8.8**

### Property 19: Animation evaluation is eased linear interpolation

*For any* animation and *any* evaluation time `t` in `[startTime, endTime]` (with `endTime > startTime`), each animated attribute equals `lerp(startValue, targetValue, easing(progress))` where `progress = (t - startTime) / (endTime - startTime)`, and every attribute the animation does not animate is left unchanged; in particular at `t = startTime` the animated attributes equal their start values and at `t = endTime` they equal their target values.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4**

### Property 20: Evaluation is deterministic and history-independent

*For any* animation and *any* time `t`, evaluating produces the same Visual_Primitive state regardless of how many prior evaluations occurred or the order in which times were evaluated.

**Validates: Requirements 9.5**

### Property 21: Easing functions are normalized with fixed endpoints

*For any* easing function in the provided set and *any* progress fraction `p` in `[0.0, 1.0]`, the eased value lies in `[0.0, 1.0]`, with `easing(0.0) = 0.0` and `easing(1.0) = 1.0`.

**Validates: Requirements 9.6**

### Property 22: Camera zoom validation with inclusive bounds

*For any* zoom value, `zoomTo` accepts it if and only if it lies in `[0.01, 100]` (both bounds inclusive, so 100.0 is accepted); when rejected, it returns a localized out-of-range error and preserves the previous zoom factor unchanged.

**Validates: Requirements 10.5**

### Property 23: Exported frame count matches duration and frame rate

*For any* non-negative total Scene duration and *any* positive frames-per-second, the encoded frame count equals `round(duration · fps)`.

**Validates: Requirements 11.3**

### Property 24: Localization resolution and fallback chain

*For any* requested locale string and *any* text key, the active locale is set to the requested locale when it is in the supported set `{en, es}` and to English otherwise; and resolving a key returns the active-locale string when present, otherwise the English string when present, otherwise the key identifier itself.

**Validates: Requirements 3.3, 3.6, 3.7**

### Property 25: Project round-trip equivalence with schema version

*For any* Scene authored in the Authoring_GUI, serializing it to a Project_File and reconstructing a Scene from that Project_File yields a Scene equivalent to the original, and every serialized Project_File records the schema version identifier.

**Validates: Requirements 13.5, 14.1, 14.2, 14.3, 14.5**

## Error Handling

Errors are modeled as data, not thrown exceptions, in the pure core. Public engine operations that can fail return `Result<T, LocalizedError>`; the GUI/shell layer decides how to surface them. Every `LocalizedError` carries a text key (and optional parameters), so all messages flow through the Localization Service and obey the fallback rules.

| Condition | Handling | Requirements |
| --- | --- | --- |
| Missing/unreadable startup resource | Attempt localized error naming the resource; halt startup without opening GUI | 1.6, 1.7 |
| Unsupported locale requested | Fall back to English; record localized warning naming the requested locale | 3.7 |
| Missing text key (active + en) | Display the key identifier; record localized warning naming the key | 3.6 |
| Undefined Output_Format id selected | Reject; keep active format; localized error listing available ids | 5.7 |
| Invalid opacity/scale write | Reject; retain previous value; localized error naming the attribute | 6.8 |
| Out-of-range code line/token request | Reject; content unchanged; localized error naming the request | 7.7, 7.8 |
| Negative animation/wait duration | Reject; timeline + cursor unchanged; localized invalid-duration error | 8.8 |
| State query outside `[0, total]` | Reject; localized out-of-range error | 8.7 |
| Invalid camera zoom | Reject; preserve zoom; attempt localized out-of-range error | 10.5 |
| Export of zero-duration scene | Reject before spawning encoder; localized "no content" error | 11.7 |
| Encoder failure / early termination | Localized encoding-failure message; no output path reported | 11.6, 11.8 |
| Malformed/unparseable Project_File | Localized error naming the file; current scene unchanged | 14.4 |

Guiding rules:
- **Fail closed, leave state intact.** Rejected operations never partially mutate scene, timeline, camera, or primitive state.
- **Validate at the boundary.** Setters and schedulers validate before mutation so invariants assumed by the pure properties always hold.
- **Localize everything.** No user-facing literal is emitted directly; all go through text keys.

## Testing Strategy

### Dual Approach

- **Unit / example tests** cover specific behaviors, named defaults, per-language highlighting, and the documented error scenarios (e.g., 1.6/1.7 startup-failure, 11.5/11.6 export success/failure, 5.1/5.6 format presets and default, 10.4 camera init, 15.5 attribution).
- **Property-based tests** cover the universally quantified properties above across many generated inputs.
- **Integration tests** cover FFmpeg encoding (11.1, 11.2, 11.4, 11.8), startup/packaging (1.2–1.4, 2.1, 15.3, 15.4), and renderer target sizing (5.2).
- **Smoke tests / static checks** cover one-time setup and process invariants (1.1 GUI-only access, 3.5 no hard-coded literals, 2.5 unique versions, 12.4 shared Renderer, 15.1/15.2/15.6 tooling and repo content).

### Property-Based Testing

Property-based testing is appropriate here because the engine core is dominated by pure functions over large input spaces (points, formats, cameras, timelines, animations, source strings, scenes). The team MUST:

- Use an established property-based testing library for TypeScript (**fast-check**) rather than implementing property testing from scratch.
- Run **at least 100 iterations** per property test.
- Tag each property test with a comment referencing its design property, in the format:
  `// Feature: vivace-core, Property {number}: {property_text}`
- Implement **each correctness property with a single property-based test**.

Generators to build:
- `Vec2` (bounded logical coordinates, including negatives and zero).
- `OutputFormat` (random width/height/fps, plus families sharing an aspect ratio for Property 3; include vertical, landscape, and square shapes).
- `CameraState` (zoom in and out of `[0.01, 100]`, arbitrary centers).
- `PrimitiveState` and primitive trees (containers with nested children for Property 9; add/remove op sequences for Property 7).
- Attribute values spanning valid ranges and out-of-range values, including the endpoints `0.0`, `1.0`, `1000.0`, and `360.0` and the camera bound `100.0` (Edge cases 6.5, 7.8).
- Source strings (empty, blank lines, mixed indentation, multi-byte/Unicode, trailing newlines) paired with supported and unsupported language identifiers.
- `play`/`wait` operation sequences with non-negative and negative durations.
- `AnimationSpec` of each kind with random start/target values, paired with evaluation times across and outside `[start, end]`.
- Locale strings inside and outside `{en, es}`, and partial locale bundles with deliberately missing keys.
- Whole `Scene` instances for the persistence round-trip (Property 25), plus malformed JSON strings for the 14.4 edge case.

### Renderer and UI Testing

Canvas 2D output is validated with example-based and snapshot tests (not PBT): render representative scenes at each format and compare against approved frames; verify preview surface aspect ratio (12.2) and re-render on property change (12.3). The renderer-independence goal is checked structurally by ensuring primitives emit only backend-agnostic `DrawCommand`s and never call canvas APIs directly.

### Encoding and Distribution Testing

Encoding is validated with integration tests that run the bundled FFmpeg on short scenes and probe the resulting MP4/WebM for resolution, frame rate, and frame count (cross-checking Property 23 end-to-end). Distribution is validated by CI building portable bundles per target OS, publishing version-labeled artifacts with checksums, and running the full test suite on each proposed change.
