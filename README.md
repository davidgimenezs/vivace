# Animation Engine

A code-aware animation framework for educational programming videos.
Built from scratch with Skia + FFmpeg, designed for multi-format output
(YouTube 16:9, Shorts/Reels 9:16).

See [design-doc.md](design-doc.md) for the full architecture.

## Quick Start

### Install

```bash
uv sync
```

### Render an example

```bash
uv run animate render scenes/example.py:HelloScene --format youtube_hd
uv run animate render scenes/example.py:HelloScene --format youtube_short
```

Output is written to `output/`.

### List available formats

```bash
uv run animate formats
```

## Project Layout

```
engine/
  core/          # Scene, Mobject, Animation, Renderer, Camera, Format
  primitives/    # Text, Shape, Arrow, CodeBlock
  semantic/      # Variable, Scope, CallStackFrame (semantic objects)
  animations/    # FadeIn, Move, WriteCode, Assign...
  adapters/      # Language parsers (python/, c/, java/) - Phase 2+
  courses/       # Course-specific helpers - Phase 2+
  cli.py         # `animate` CLI entry point
scenes/          # Example & reusable scenes
tests/
```

## Development

```bash
uv sync --extra dev
uv run pytest
uv run ruff check .
```

## Status

Phase 1 (Core) — in progress. See roadmap in [design-doc.md](design-doc.md#18-roadmap).
