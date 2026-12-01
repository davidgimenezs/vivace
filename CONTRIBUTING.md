# Contributing to Vivace

Thanks for your interest in contributing to **Vivace**, the code animation render
engine for computer science and programming education built by the
[Club de Programación FIUNA (CPF)](https://github.com/cpfiuna).

Vivace is a [Tauri 2](https://v2.tauri.app/) desktop application with a
TypeScript engine and GUI running in the WebView and a Rust core handling the
native shell (file system, bundled resources, and the FFmpeg encoder sidecar).
This guide describes how to set up your environment, build, test, and package
the application from source.

## Prerequisites

Install the following before building Vivace:

- **Node.js >= 18** and **npm** — runs the TypeScript engine/GUI tooling
  (Vite, Vitest, TypeScript). Check the version in `package.json` under
  `engines.node`.
- **Rust toolchain (stable)** — required by Tauri for the native core. Install
  via [rustup](https://rustup.rs/). Tauri builds against the stable toolchain.
- **Tauri system dependencies** — the platform webview and build libraries
  required by Tauri 2. Follow the official prerequisites guide for your OS:
  <https://v2.tauri.app/start/prerequisites/>. In summary:
  - **Windows:** Microsoft Visual Studio C++ Build Tools and the
    WebView2 runtime (preinstalled on current Windows 10/11).
  - **macOS:** Xcode Command Line Tools (`xcode-select --install`).
  - **Linux:** the WebKitGTK and related development packages
    (for example `webkit2gtk-4.1`, `libgtk-3-dev`, `librsvg2-dev`,
    `build-essential`, and `libssl-dev`). Exact package names vary by
    distribution; see the Tauri prerequisites guide.

The application bundles its own FFmpeg sidecar for video encoding, so you do
**not** need a separately installed FFmpeg to run the packaged app. A local
FFmpeg may be useful while developing the encoding pipeline.

## Getting the Source

```bash
git clone https://github.com/cpfiuna/vivace.git
cd vivace
```

> The `Vivace legacy/` folder contains the original Python prototype. It is kept
> for design reference only and is **not** part of the build. Do not modify it.

## Installing Dependencies

Install the JavaScript/TypeScript dependencies from the project root:

```bash
npm install
```

Rust crates for the Tauri core are fetched and compiled automatically by Cargo
the first time you run a Tauri command (`npm run tauri dev` or
`npm run tauri build`).

## Running the App in Development

Launch the desktop app with hot-reloading of the WebView frontend:

```bash
npm run tauri dev
```

This starts the Vite dev server and the Tauri shell together. To run only the
web frontend in a browser (without the native shell), use:

```bash
npm run dev
```

## Building

Build the frontend bundle (type-checks first, then produces the production web
assets):

```bash
npm run build
```

Build the full portable desktop application (frontend + Rust core, producing a
distributable bundle for your current operating system):

```bash
npm run tauri build
```

## Type Checking

Run the TypeScript type checker without emitting output:

```bash
npm run typecheck
```

## Running Tests

Run the full automated test suite once (unit and property-based tests via
Vitest):

```bash
npm test
```

Property-based tests use [fast-check](https://github.com/dubzzz/fast-check).
During active development you can keep tests running in watch mode:

```bash
npm run test:watch
```

## Packaging Portable Bundles

Vivace is distributed as portable, install-free bundles published through GitHub
releases. Bundles are produced per operating system by running the Tauri build
on (or for) that OS:

```bash
npm run tauri build
```

The resulting artifacts are written under `src-tauri/target/release/bundle/`.
Typical targets per OS:

- **Windows:** a portable `.exe` (and optionally an installer). The portable
  executable runs without an installation step or administrator privileges.
- **macOS:** a `.app` bundle (optionally packaged in a `.dmg`).
- **Linux:** an `AppImage` (portable) and/or `.deb`/`.rpm` packages.

Because each platform's bundle must be produced on a matching host, per-OS
bundles are normally built in CI and attached to the corresponding GitHub
release. See the build/CI configuration for how release artifacts, version
labels, and checksums are generated.

## Project Structure

The engine follows a "pure core, impure shell" layout. Pure, property-testable
logic lives in TypeScript modules under `src/`; privileged operations live in
the Rust core under `src-tauri/`.

| Path | Responsibility |
| --- | --- |
| `src/core` | Core value types (`Vec2`, `RGBA`, `PrimitiveState`, `OutputFormat`, `CameraState`), the `Result`/`LocalizedError` model, and shared constants (`LOGICAL_HEIGHT`). |
| `src/engine` | Scene engine: output formats, layout modes, safe zones, primitives, the scene/timeline graph, and `stateAt` state computation. |
| `src/animation` | Easing functions and the pure animation evaluation system. |
| `src/render` | Renderer abstraction, `DrawCommand` types, the projection (logical → pixel) math, and the Canvas 2D backend. |
| `src/l10n` | Localization service and locale bundles (`en.json` default/fallback, `es.json`). |
| `src/persistence` | Project file serialization/deserialization with schema versioning. |
| `src/encoding` | Frame-count math and frame-capture helpers for the encoding pipeline. |
| `src/gui` | Authoring GUI panels, live preview, and version/attribution display. |
| `src-tauri` | Rust Tauri core: IPC commands, bundled-resource loading, startup sequence, and the FFmpeg encoder controller. |

## Coding Conventions

- The scene engine and pure-logic modules must not reference Canvas or other
  I/O APIs directly — keep rendering behind the `Renderer` abstraction and
  keep coordinate, timeline, animation, and localization logic pure.
- Route every user-facing string through the localization service
  (`LocalizationService.t(key)`) rather than hard-coding literals.
- Add both unit tests and, where a behavior is a universal property, a
  fast-check property test. Tag each property test with
  `// Feature: vivace-core, Property {number}: {property_text}` and run at
  least 100 iterations.
- Run `npm run typecheck` and `npm test` before opening a pull request.

## Submitting Changes

1. Create a feature branch off `main`.
2. Make your changes with accompanying tests.
3. Ensure `npm run typecheck` and `npm test` pass.
4. Open a pull request describing the change, how it was tested, and any
   follow-up work. CI runs the test suite on each proposed change.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](./LICENSE), the same license that covers the project.

---

Vivace is a project of the **Club de Programación FIUNA (CPF)**.
