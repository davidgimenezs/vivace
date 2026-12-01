# Implementation Plan: vivace-core

## Overview

This plan implements the `vivace-core` foundation: a Tauri 2 desktop shell hosting a TypeScript scene/animation engine, a renderer abstraction with a Canvas 2D backend, a logical-unit coordinate space with multi-format output, internationalization, project persistence, and an FFmpeg-based encoding pipeline.

The build order follows the design's "pure core, impure shell" principle: pure logic modules (projection, formats, localization, primitives, animation, timeline, camera, frame math, persistence) are implemented and property-tested first, then the renderer, then the Tauri shell, encoding, GUI, and distribution tooling are wired on top. Each task builds on prior tasks and ends with integration so there is no orphaned code.

Implementation language: **TypeScript** (engine + GUI) with a **Rust** Tauri core, as specified in the design. Property-based tests use **fast-check** with **at least 100 iterations** per property test, and each property test is tagged with `// Feature: vivace-core, Property {number}: {property_text}`.

## Tasks

- [x] 1. Set up project structure, tooling, and core value types
  - [x] 1.1 Scaffold Tauri 2 + TypeScript project and test framework
    - Create the Tauri 2 project with a TypeScript WebView frontend and Rust core
    - Establish the source layout (`src/core`, `src/engine`, `src/animation`, `src/render`, `src/l10n`, `src/persistence`, `src/encoding`, `src/gui`, and the Rust `src-tauri`)
    - Configure the test runner (Vitest) and add `fast-check` as a dependency for property-based testing
    - _Requirements: 1.1, 15.2_

  - [x] 1.2 Define core value types and the Result/error model
    - Implement `Vec2`, `RGBA`, `Stroke`, `PrimitiveState`, `OutputFormat`, `CameraState`, and the `LOGICAL_HEIGHT = 9.0` constant
    - Implement `Result<T, E>` and `LocalizedError` (text key plus optional params) so failable operations return data rather than throwing
    - _Requirements: 3.5, 4.1_

- [x] 2. Implement projection (pure logical-to-pixel mapping)
  - [x] 2.1 Implement the Projection module
    - Implement `logicalWidth(fmt)`, `pixelsPerUnit(fmt)`, and `logicalToPixel(p, fmt, cam)` exactly as specified, with origin at frame center, +y flipped, and camera zoom/center applied
    - _Requirements: 4.1, 4.2, 4.3, 4.5, 10.1_

  - [x]* 2.2 Write property test for projection correctness under format and camera
    - **Property 1: Projection correctness under format and camera**
    - **Validates: Requirements 4.1, 4.3, 4.5, 10.1, 10.2, 10.3**

  - [x]* 2.3 Write property test for logical width from aspect ratio
    - **Property 2: Logical width from aspect ratio**
    - **Validates: Requirements 4.2**

  - [x]* 2.4 Write property test for resolution independence at equal aspect ratio
    - **Property 3: Resolution independence at equal aspect ratio**
    - **Validates: Requirements 4.4**

- [x] 3. Implement output format model, layout mode, and safe zone
  - [x] 3.1 Implement built-in formats, layout-mode derivation, and safe-zone computation
    - Define `BUILTIN_FORMATS` (`youtube_hd` 1920x1080@60 default, `vertical_hd` 1080x1920@30, `square_hd` 1080x1080@30)
    - Implement `layoutModeFor(fmt)` (vertical when height > width, otherwise horizontal, exactly one exposed) and `safeZone(fmt)` (central 80% width/height, centered)
    - _Requirements: 5.1, 5.3, 5.4, 5.5, 5.6_

  - [x]* 3.2 Write property test for orientation-determined layout mode
    - **Property 4: Orientation determines exactly one layout mode**
    - **Validates: Requirements 5.3, 5.5**

  - [x]* 3.3 Write property test for centered central-80% safe zone
    - **Property 5: Safe zone is the centered central 80%**
    - **Validates: Requirements 5.4**

  - [x]* 3.4 Write unit tests for named format presets and default
    - Assert the three built-in formats' pixel dimensions/fps and that `youtube_hd` is the default active format
    - _Requirements: 5.1, 5.6_

- [x] 4. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Implement the localization service
  - [x] 5.1 Implement LocalizationService with locale bundles and fallback
    - Implement `setLocale` (unsupported locale falls back to English with a recorded localized warning) and `t(key, params)` with the active → English → key-identifier resolution chain
    - Create `en.json` (authoritative full key set) and `es.json` locale bundles
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 3.6, 3.7_

  - [x]* 5.2 Write property test for localization resolution and fallback chain
    - **Property 24: Localization resolution and fallback chain**
    - **Validates: Requirements 3.3, 3.6, 3.7**

  - [x]* 5.3 Write unit tests for unsupported-locale and missing-key warnings
    - Assert a warning is recorded for an unsupported requested locale and for a key absent from both active and English bundles, and that the key identifier is displayed in the missing-key case
    - _Requirements: 3.6, 3.7_

- [x] 6. Implement primitives and scene-engine object management
  - [x] 6.1 Implement the primitive hierarchy and default state
    - Implement `Primitive` base plus `TextPrimitive`, `ShapePrimitive`, `ArrowPrimitive`, `ContainerPrimitive`, and the `CodeBlock` shell, each with `toDrawCommands(base)`
    - Initialize new primitives with position at origin, opacity 1.0, scale 1.0, rotation 0.0
    - _Requirements: 6.1, 6.3, 6.6_

  - [x] 6.2 Implement SceneEngine add/remove/get and format selection
    - Implement `addPrimitive`, `removePrimitive`, `getPrimitive`, `setActiveFormat` (rejects undefined ids with a localized error listing available ids, leaving the active format unchanged), `activeFormat`, `layoutMode`, and `safeZone`
    - _Requirements: 6.2, 6.7, 5.2, 5.7_

  - [x]* 6.3 Write property test for rejected, inert undefined-format selection
    - **Property 6: Selecting an undefined format is rejected and inert**
    - **Validates: Requirements 5.7**

  - [x]* 6.4 Write property test for primitive membership in rendered frames
    - **Property 7: Primitive membership in rendered frames**
    - **Validates: Requirements 6.2, 6.7**

  - [x]* 6.5 Write property test for default attributes on add
    - **Property 8: Default attributes on add**
    - **Validates: Requirements 6.6**

  - [x] 6.6 Implement attribute setters with validation and container translation
    - Implement `setOpacity` and `setScale` (reject out-of-range values with a localized error naming the attribute and retain the previous value), `setRotation` (normalized into `[0, 360)`), and `movePrimitive` (a container translation moves every descendant by the same vector, preserving child offsets)
    - _Requirements: 6.4, 6.5, 6.8_

  - [x]* 6.7 Write property test for container translation preserving child offsets
    - **Property 9: Container translation preserves child offsets**
    - **Validates: Requirements 6.4**

  - [x]* 6.8 Write property test for rejected, non-destructive invalid attribute writes
    - **Property 10: Invalid attribute writes are rejected and non-destructive**
    - **Validates: Requirements 6.8**

- [x] 7. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Implement the code block with syntax highlighting and addressing
  - [x] 8.1 Implement CodeBlock tokenization, addressing, and accessors
    - Tokenize source for `{c, cpp, java, python}` via a TypeScript highlighting library; unsupported language ids render as plain text while still exposing addressing
    - Preserve source verbatim; expose `lineCount`, `getLine`, and `getToken`; return localized out-of-range errors (including empty-source: exactly one line at index 0 with zero tokens) without mutating content
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_

  - [x]* 8.2 Write property test for verbatim source preservation
    - **Property 11: Code block source is preserved verbatim**
    - **Validates: Requirements 7.6**

  - [x]* 8.3 Write property test for well-formed addressing across any language
    - **Property 12: Code block addressing is well-formed for any language**
    - **Validates: Requirements 7.3, 7.4, 7.5**

  - [x]* 8.4 Write property test for out-of-range and empty-block request errors
    - **Property 13: Out-of-range and empty code block requests error without mutation**
    - **Validates: Requirements 7.7, 7.8**

  - [x]* 8.5 Write unit tests for per-language highlighting
    - Assert representative tokens are highlighted for each of C, C++, Java, and Python
    - _Requirements: 7.1, 7.2_

- [x] 9. Implement the animation system
  - [x] 9.1 Implement easing functions
    - Implement `linear`, `easeIn`, `easeOut`, `easeInOut` mapping `[0,1]→[0,1]` with `f(0)=0` and `f(1)=1`
    - _Requirements: 9.6_

  - [x]* 9.2 Write property test for normalized easing with fixed endpoints
    - **Property 21: Easing functions are normalized with fixed endpoints**
    - **Validates: Requirements 9.6**

  - [x] 9.3 Implement AnimationSpec kinds and pure evaluation
    - Implement `AnimationSpec` (`fadeIn`, `fadeOut`, `move`, `scale`, `rotate`, `highlight`) and a pure `evaluate(spec, base, alpha)` returning attribute overrides via eased linear interpolation, leaving non-animated attributes untouched; start values at `alpha = 0`, target values at `alpha = 1`
    - _Requirements: 9.1, 9.2, 9.3, 9.4_

  - [x]* 9.4 Write property test for eased linear interpolation
    - **Property 19: Animation evaluation is eased linear interpolation**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4**

  - [x]* 9.5 Write property test for deterministic, history-independent evaluation
    - **Property 20: Evaluation is deterministic and history-independent**
    - **Validates: Requirements 9.5**

- [x] 10. Implement the timeline and scene-state computation
  - [x] 10.1 Implement Timeline scheduling and duration
    - Implement `play` (append entry at `startTime = cursor`, advance cursor by duration), `wait` (advance cursor only), `totalDuration` (max end time or 0), and rejection of negative durations leaving timeline and cursor unchanged with a localized error; initialize cursor to 0
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.8_

  - [x]* 10.2 Write property test for timeline scheduling and cursor advancement
    - **Property 14: Timeline scheduling places entries and advances the cursor**
    - **Validates: Requirements 8.1, 8.3, 8.4**

  - [x]* 10.3 Write property test for total duration as latest end time
    - **Property 15: Total duration is the latest end time**
    - **Validates: Requirements 8.5**

  - [x]* 10.4 Write property test for rejected, inert negative durations
    - **Property 18: Negative durations are rejected and inert**
    - **Validates: Requirements 8.8**

  - [x] 10.5 Implement SceneEngine stateAt and display-list generation
    - Reject `t < 0` or `t > totalDuration` with a localized out-of-range error; otherwise restart from base state, classify each entry as completed/interpolated/unaffected by `t`, and emit the resolved `DisplayList` of `DrawCommand`s
    - _Requirements: 8.6, 8.7_

  - [x]* 10.6 Write property test for state-at classification by query time
    - **Property 16: State-at classifies every animation by query time**
    - **Validates: Requirements 8.6**

  - [x]* 10.7 Write property test for rejected out-of-range state queries
    - **Property 17: Out-of-range state queries are rejected**
    - **Validates: Requirements 8.7**

- [x] 11. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 12. Implement the camera
  - [x] 12.1 Implement Camera zoom and pan with validation
    - Implement `zoomTo` (accept `[0.01, 100]` inclusive, reject otherwise with a localized error preserving the previous zoom), `panTo` (preserves zoom), and `snapshot`; initialize zoom 1.0, center origin
    - _Requirements: 10.2, 10.3, 10.4, 10.5_

  - [x]* 12.2 Write property test for camera zoom validation with inclusive bounds
    - **Property 22: Camera zoom validation with inclusive bounds**
    - **Validates: Requirements 10.5**

  - [x]* 12.3 Write unit test for camera initialization defaults
    - Assert initial zoom 1.0 and center at the logical origin
    - _Requirements: 10.4_

- [x] 13. Implement the renderer abstraction and Canvas 2D backend
  - [x] 13.1 Define the Renderer interface and DrawCommand types
    - Define `DrawCommand` variants (text, rect, ellipse, path, arrow) in logical units, `RenderTarget`, and the `Renderer` interface (`beginFrame`, `submit`, `endFrame`, `readPixels`, `target`)
    - _Requirements: 12.4_

  - [x] 13.2 Implement Canvas2DRenderer
    - Wrap `HTMLCanvasElement` (preview) and `OffscreenCanvas` (export); project every logical coordinate via `logicalToPixel` and every length via `pixelsPerUnit × zoom`; apply opacity through `globalAlpha` and rotation around the projected position; implement `readPixels` via `getImageData`
    - _Requirements: 4.3, 6.5, 11.1_

  - [x]* 13.3 Write snapshot/example tests for representative scenes
    - Render representative scenes at each format and compare against approved frames; verify primitives emit only backend-agnostic draw commands
    - _Requirements: 5.2, 12.4_

- [x] 14. Implement project persistence
  - [x] 14.1 Implement ProjectStore serialize/deserialize with schema version
    - Implement `serialize(scene)` (records `SCHEMA_VERSION` and the full scene: primitive tree, timeline, cursor, active format id, background) and `deserialize(json)` reconstructing identical object graphs; malformed/unparseable input returns a localized error naming the file and leaves the current scene unchanged
    - _Requirements: 13.5, 14.1, 14.2, 14.4, 14.5_

  - [x]* 14.2 Write property test for round-trip equivalence with schema version
    - **Property 25: Project round-trip equivalence with schema version**
    - **Validates: Requirements 13.5, 14.1, 14.2, 14.3, 14.5**

  - [x]* 14.3 Write unit test for malformed project-file handling
    - Assert malformed JSON returns a localized error naming the file and leaves the current scene unchanged
    - _Requirements: 14.4_

- [x] 15. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 16. Implement the Tauri application shell
  - [x] 16.1 Implement Rust IPC commands
    - Implement `read_bundled_resource`, `save_project`, `open_project`, and `app_version` (from bundle metadata), each returning typed results to the WebView
    - _Requirements: 1.4, 2.3, 14.1, 14.2_

  - [x] 16.2 Implement startup sequence and bundled-resource loading
    - Load required bundled resources (locale bundles, fonts, FFmpeg sidecar metadata) at startup; on a missing/unreadable resource, attempt a localized error naming the resource and halt without opening the GUI; otherwise present the Authoring GUI; run without installation, elevation, or network
    - _Requirements: 1.2, 1.3, 1.4, 1.6, 1.7_

  - [x]* 16.3 Write integration tests for startup and resource-error scenarios
    - Assert the GUI opens within the budget on a valid bundle and that a missing required resource halts startup with the localized error path
    - _Requirements: 1.2, 1.6, 1.7_

- [x] 17. Implement the encoding pipeline
  - [x] 17.1 Implement frame-count computation
    - Implement `frameCount(duration, fps) = round(duration × fps)` as a pure function
    - _Requirements: 11.3_

  - [x]* 17.2 Write property test for exported frame count
    - **Property 23: Exported frame count matches duration and frame rate**
    - **Validates: Requirements 11.3**

  - [x] 17.3 Implement EncoderController and frame streaming (Rust)
    - Spawn the FFmpeg sidecar (rawvideo RGBA in → MP4 `libx264`/`yuv420p`, WebM `libvpx-vp9` out); stream frame bytes over a Tauri channel to stdin; close stdin and await exit
    - _Requirements: 11.1, 11.2, 11.4_

  - [x] 17.4 Implement the export flow and result reporting
    - Capture frames via the offscreen renderer for indices `0..frameCount`, drive the encoder, reject zero-duration scenes with a localized "no content to export" error before spawning FFmpeg, report the output path on success, and report a localized failure message with no path on failure/early termination
    - _Requirements: 11.5, 11.6, 11.7, 11.8_

  - [x]* 17.5 Write integration tests for FFmpeg encoding
    - Encode short scenes and probe resulting MP4/WebM for resolution, frame rate, and frame count; assert failure reporting on encoder termination
    - _Requirements: 11.2, 11.4, 11.8_

- [x] 18. Implement the authoring GUI and live preview
  - [x] 18.1 Implement authoring panels wired to the SceneEngine
    - Build the object panel (add/select/remove), properties panel (position, opacity, scale, rotation via validating setters), timeline panel (add animations, set durations), and format selector; ensure GUI-authored and project-loaded scenes construct identical SceneEngine objects
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_

  - [x] 18.2 Implement live preview through the shared renderer
    - Render `stateAt(cursor)` through the same `Renderer` used for export at the active format aspect ratio; update the frame on timeline-position selection and on property changes
    - _Requirements: 12.1, 12.2, 12.3, 12.4_

  - [x] 18.3 Implement version display and CPF attribution
    - Display the release semantic version (from `app_version`) and Club de Programación FIUNA attribution in the GUI; route all displayed text through the localization service
    - _Requirements: 2.3, 3.4, 15.5_

  - [x]* 18.4 Write UI tests for preview behavior
    - Assert the preview surface uses the active-format aspect ratio and re-renders on a property change
    - _Requirements: 12.2, 12.3_

- [x] 19. Implement build, distribution, and contributor tooling
  - [x] 19.1 Configure single-command build, test, and packaging
    - Provide one documented command each to build the application, run the full test suite, and package portable bundles for Windows, macOS, and Linux
    - _Requirements: 15.1, 15.2, 15.4_

  - [x] 19.2 Configure CI for releases and proposed changes
    - Run the full test suite on each proposed change; build per-OS portable bundles; publish version-labeled artifacts conforming to MAJOR.MINOR.PATCH with per-artifact checksums and a unique version per release
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 15.3, 15.4_

  - [x] 19.3 Add license file and contributor documentation
    - Add the license file and contributor setup documentation describing build, test, and packaging
    - _Requirements: 15.6_

- [x] 20. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional test tasks and can be skipped for a faster MVP; core implementation tasks are never optional.
- Each property test must use fast-check, run at least 100 iterations, and carry the tag `// Feature: vivace-core, Property {number}: {property_text}`.
- Each correctness property is implemented as a single property-based test, placed close to the implementation it validates so regressions surface early.
- Per the design's Testing Strategy, infrastructure, packaging, FFmpeg integration, and GUI/renderer behaviors are covered by unit, integration, and snapshot tests rather than property tests.
- Each task references specific requirements (granular sub-requirements) for traceability; checkpoints provide incremental validation breaks.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "3.1", "5.1", "6.1", "9.1", "17.1", "19.1", "19.3"] },
    { "id": 3, "tasks": ["2.2", "2.3", "2.4", "3.2", "3.3", "3.4", "5.2", "5.3", "9.2", "9.3", "17.2", "6.2", "8.1", "12.1", "13.1"] },
    { "id": 4, "tasks": ["6.3", "6.4", "6.5", "6.6", "8.2", "8.3", "8.4", "8.5", "9.4", "9.5", "12.2", "12.3", "13.2", "10.1"] },
    { "id": 5, "tasks": ["6.7", "6.8", "10.2", "10.3", "10.4", "10.5", "13.3", "14.1", "16.1"] },
    { "id": 6, "tasks": ["10.6", "10.7", "14.2", "14.3", "16.2", "17.3"] },
    { "id": 7, "tasks": ["16.3", "17.4", "18.1"] },
    { "id": 8, "tasks": ["17.5", "18.2", "18.3"] },
    { "id": 9, "tasks": ["18.4", "19.2"] }
  ]
}
```
