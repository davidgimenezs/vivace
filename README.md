# Vivace

Vivace is a code animation render engine for computer science and programming
education, built for the Club de Programación FIUNA (CPF). It is a self-contained,
portable, install-free desktop application (Tauri 2 + TypeScript) for producing
educational video animations of code, data structures, memory models, and related
CS concepts without writing animation code by hand.

This repository contains `vivace-core`: the application shell plus the rendering,
scene, animation, and multi-format output engine that future feature specs build on.

## Tech Stack

- **Application shell:** Tauri 2 (Rust core + WebView frontend), distributed as
  portable bundles via GitHub releases.
- **Engine and GUI:** TypeScript.
- **Rendering:** HTML Canvas 2D behind a renderer abstraction.
- **Video encoding:** FFmpeg, bundled as a sidecar binary.
- **Tests:** Vitest + fast-check (property-based testing).

## Prerequisites

- [Node.js](https://nodejs.org/) 18 or newer (includes `npm`).
- The [Rust toolchain](https://www.rust-lang.org/tools/install) (`rustc` + `cargo`),
  required by Tauri to build the desktop application and package bundles.
- Platform packaging dependencies required by Tauri. See the
  [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/) for the
  exact system packages per operating system (for example, WebView2 on Windows,
  Xcode command line tools on macOS, and `webkit2gtk` / build tooling on Linux).

Install the JavaScript dependencies once after cloning:

```bash
npm install
```

## Build, Test, and Package

Each task below has a single documented command.

### Build the application

Builds the full desktop application (TypeScript frontend bundle, then the Tauri
desktop binary):

```bash
npm run package
```

This runs `tauri build`, which first runs the frontend build
(`npm run build` → `tsc --noEmit && vite build`) via the configured
`beforeBuildCommand`, then compiles the Rust core and produces the desktop app.

To build only the frontend assets (no desktop binary), use:

```bash
npm run build
```

### Run the full test suite

Runs the complete automated test suite once (unit tests and property-based tests)
and exits:

```bash
npm test
```

For an interactive watch mode during development, use `npm run test:watch`.
To type-check without emitting output, use `npm run typecheck`.

### Package portable bundles

Packaging uses the same single command on each operating system. Tauri's bundler
emits the native portable bundles for the OS it runs on (the project's
`bundle.targets` is set to `"all"`):

```bash
npm run package
```

Run this command **on each target operating system** to produce that platform's
bundles. Tauri does not cross-compile bundles for other operating systems from a
single host, so per-OS bundles are produced on their respective platforms (CI
runs this on a matrix of OS runners):

| Operating system | Command            | Typical artifacts                        |
| ---------------- | ------------------ | ---------------------------------------- |
| Windows          | `npm run package`  | `.exe` (NSIS) and `.msi` installers      |
| macOS            | `npm run package`  | `.app` bundle and `.dmg` disk image      |
| Linux            | `npm run package`  | `.AppImage` and `.deb` packages          |

Built artifacts are written under `src-tauri/target/release/bundle/`.

## Project Layout

```
src/                 TypeScript engine + GUI
  core/              Core value types and the Result/error model
  engine/            Scene engine, formats, primitives
  animation/         Easing and animation system
  render/            Renderer abstraction, Canvas 2D backend, projection
  encoding/          Frame-count math and encoding helpers
  l10n/              Localization service and locale bundles (en, es)
  persistence/       Project file serialization
  gui/               Authoring GUI
src-tauri/           Rust Tauri core (shell, IPC commands, packaging config)
```

## License

Vivace is released under the [MIT License](./LICENSE).
