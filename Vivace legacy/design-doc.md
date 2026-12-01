# Code Animation Framework — Design Document

## 1. Overview

This project aims to build a **code-aware animation framework** designed specifically for creating educational programming videos. The system will enable instructors and students to visually explain programming concepts across multiple courses using structured, reusable animation primitives.

Unlike general-purpose animation tools, this framework will understand **code semantics, execution flow, and data transformations**, allowing creators to animate not just visuals, but computation itself.

---

## 2. Goals

### Primary Goals

* Enable creation of high-quality programming animations
* Support core university courses:

  * Fundamentos de Programación (Python)
  * Estructuras de Datos y Algoritmos (C)
  * Programación Orientada a Objetos (Java)
* Provide reusable abstractions for common teaching patterns
* Reduce animation complexity via high-level semantic APIs

### Secondary Goals

* Allow contributions from students (extensible system)
* Support rapid iteration for educational content
* Enable consistent visual language across courses

---

## 3. Non-Goals

* Real-time interactive IDE replacement
* Full debugger implementation (initially)
* Full compiler-level correctness guarantees
* Production-grade video editing replacement

---

## 4. System Architecture

The framework is structured into five main layers:

### 4.1 Rendering Layer

Handles drawing and animation of visual elements.

**Responsibilities:**

* Shapes, text, arrows, panels
* Transformations (move, scale, fade, morph)
* Timing and interpolation
* Camera control (zoom, pan, focus)

---

### 4.2 Scene Engine

Controls sequencing and orchestration.

**Responsibilities:**

* Timeline management
* Scene composition
* Layering and grouping
* Transitions between scenes

---

### 4.3 Semantic Layer

Represents programming concepts.

**Responsibilities:**

* Variables, functions, objects
* Data structures
* Execution flow
* Memory representation

---

### 4.4 Language Adapters

Translate source code into semantic representations.

**Adapters:**

* Python Adapter
* C Adapter
* Java Adapter

**Responsibilities:**

* Parse code (AST or partial parsing)
* Identify symbols and relationships
* Map syntax to semantic objects

---

### 4.5 Authoring API

User-facing interface for creating animations.

**Responsibilities:**

* Declarative scene construction
* High-level animation commands
* Course-specific helpers

---

## 5. Core Concepts

### 5.1 Scene

A scene represents a sequence of animations.

```python
class Scene:
    def construct(self):
        pass
```

---

### 5.2 CodeBlock

Displays syntax-highlighted code with token-level control.

Features:

* Line highlighting
* Token highlighting
* Inline transformations
* Code diff support

---

### 5.3 Visual Primitives

#### Base Primitives

* Text
* Shape
* Arrow
* Container
* Panel

#### Composite Primitives

* CodeBlock
* Graph
* Tree
* Table
* Timeline

---

### 5.4 Semantic Objects

#### General

* Variable
* Function
* Scope
* CallStackFrame

#### Python

* List
* Dict
* NumPyArray
* Plot

#### C

* MemoryCell
* Pointer
* Struct
* LinkedNode

#### Java

* Class
* Object
* Reference
* Interface

---

## 6. Animation System

### 6.1 Basic Animations

* FadeIn / FadeOut
* Move
* Scale
* Rotate
* Highlight
* Transform
* Morph

---

### 6.2 Code-Specific Animations

* WriteCode (typing effect)
* HighlightLine
* HighlightToken
* ReplaceCode
* ShowDiff

---

### 6.3 Semantic Animations

* Assign(variable, value)
* Call(function)
* Return(value)
* Link(pointer → target)
* Traverse(node)
* Insert(node)
* Delete(node)

---

## 7. Course-Specific Features

---

### 7.1 Fundamentos (Python)

#### Concepts

* Variables
* Conditionals
* Loops
* Functions
* Lists, dicts, sets

#### NumPy

* Array visualization (grid-based)
* Axis highlighting
* Broadcasting animation
* Shape transformations

#### Matplotlib

* Step-by-step plot construction
* Data-to-visual mapping
* Axis and labels animation

---

### 7.2 EDA (C)

#### Memory Model

* Stack vs Heap
* Memory cells
* Addresses
* Pointer arrows
* Dereferencing

#### Data Structures

* Linked Lists
* Stacks / Queues
* Trees
* Graphs

#### Algorithms

* Traversals
* Sorting steps
* Search processes
* Recursion trees

---

### 7.3 OOP (Java)

#### Concepts

* Classes and objects
* Constructors
* Methods
* Encapsulation

#### Relationships

* Inheritance
* Interfaces
* Polymorphism

#### Visualization

* Object diagrams
* Reference graphs
* Class hierarchies

---

## 8. Layout System

### Features

* Auto-layout for graphs and trees
* Grid-based alignment
* Grouping and nesting
* Split-screen (code + visualization)
* Focus regions
* Format-aware layouts (horizontal vs vertical)

### 8.1 Coordinate Space

The framework uses a **logical unit space** independent of pixel resolution.
The logical height is fixed at **9 units**; the logical width varies with the
target aspect ratio.

| Format          | Aspect | Logical Space |
| --------------- | ------ | ------------- |
| YouTube / 16:9  | 16:9   | 16 × 9        |
| Shorts / Reels  | 9:16   | 9 × 16        |
| Square          | 1:1    | 9 × 9         |

Elements are positioned in logical units; the renderer scales to the output
resolution. This makes scenes portable across formats.

### 8.2 Layout Hints

Because vertical format fundamentally changes composition (e.g. split-screens
break), scenes provide a `layout()` hook that responds to the active format:

```python
class Scene:
    format: Format = YOUTUBE_HD

    def layout(self) -> Layout:
        if self.format.is_vertical:
            return VerticalLayout()   # code top, viz bottom
        return HorizontalLayout()     # code left, viz right
```

### 8.3 Safe Zones

Vertical formats (Shorts/Reels/TikTok) have platform chrome overlays.
Content should stay within the **central 80% vertically** to remain visible.
The layout system exposes a `safe_zone` region for critical content.

---

## 9. Output Formats

The framework targets multiple distribution channels from a single scene
definition.

### 9.1 Built-in Formats

| Name             | Resolution  | FPS | Ratio |
| ---------------- | ----------- | --- | ----- |
| `YOUTUBE_HD`     | 1920 × 1080 | 60  | 16:9  |
| `YOUTUBE_4K`     | 3840 × 2160 | 60  | 16:9  |
| `YOUTUBE_SHORT`  | 1080 × 1920 | 60  | 9:16  |
| `INSTAGRAM_REEL` | 1080 × 1920 | 30  | 9:16  |
| `TIKTOK`         | 1080 × 1920 | 30  | 9:16  |
| `SQUARE`         | 1080 × 1080 | 30  | 1:1   |

### 9.2 Format Model

```python
@dataclass
class Format:
    width: int
    height: int
    fps: int
    name: str

    @property
    def is_vertical(self) -> bool:
        return self.height > self.width
```

### 9.3 CLI Usage

```bash
render MyScene --format youtube_hd
render MyScene --format youtube_short
render MyScene --format instagram_reel --quality high
```

The same `Scene` subclass can render to any format; the layout system adapts.

---

## 10. Camera System

### Capabilities

* Zoom to element
* Pan across scene
* Follow objects
* Focus/blur regions
* Smooth transitions

---

## 11. Execution Engine (Planned)

Future module to simulate code execution:

* Step-by-step execution
* Call stack updates
* Variable tracking
* Branch visualization
* Loop iteration playback

---

## 12. API Design Principles

### 12.1 Declarative over imperative

Prefer:

```python
scene.show_function_call(f)
```

Over:

```python
arrow.move(...)
highlight(...)
text.fade(...)
```

---

### 12.2 Semantic-first design

Users describe **what happens**, not how to draw it.

---

### 12.3 Composability

All elements should be reusable and nestable.

---

## 13. Example Usage

```python
class Example(Scene):
    def construct(self):
        code = CodeBlock("x = 5\ny = x + 2")
        self.play(WriteCode(code))

        x = Variable("x", 5)
        y = Variable("y")

        self.play(Assign(y, x + 2))
```

---

## 14. MVP Scope

### Must Have

* CodeBlock with syntax highlighting
* Token-level highlighting
* Basic primitives (text, arrow, container)
* Scene system
* Camera controls
* Variable visualization
* Function call animation
* Python basics support

---

### Should Have

* NumPy arrays
* Simple plots
* Pointer visualization (C)
* Linked lists
* Object diagrams (Java)

---

### Nice to Have

* AST parsing
* Code diff animations
* Execution playback
* Graph algorithms

---

## 15. Technology Stack

The framework is built from scratch (no dependency on Manim or similar
engines) to retain full control over the API, semantic model, and output
pipeline.

### 15.1 Core Stack

| Layer                     | Tool                 | Purpose                                                            |
| ------------------------- | -------------------- | ------------------------------------------------------------------ |
| **Language**              | Python 3.12+         | Primary authoring language; matches the Fundamentos target course  |
| **2D Rendering**          | `skia-python`        | High-quality vector rendering (text, paths, filters, GPU-optional) |
| **Video Encoding**        | `ffmpeg-python`      | Pipe rendered frames → MP4 / WebM                                  |
| **Realtime Preview**      | `pyglet`             | Lightweight OpenGL window for live authoring feedback              |
| **Syntax Highlighting**   | `Pygments`           | Tokenize Python, C, and Java for `CodeBlock`                       |
| **Code Parsing (AST)**    | `tree-sitter`        | Unified CST/AST API across all target languages                    |
| **Python Deep Analysis**  | stdlib `ast`         | Scope, variable, and call tracking for Python adapter              |
| **Math / Interpolation**  | `numpy`              | Bezier curves, easing, vector transforms                           |
| **Data Models**           | `pydantic` v2        | Validated semantic objects (Variable, Scope, Frame, Pointer...)    |
| **Dependency Management** | `uv`                 | Fast, modern package + venv manager                                |
| **Testing**               | `pytest`             | Unit and snapshot tests                                            |
| **Documentation**         | MkDocs + Material    | User-facing docs and course guides                                 |

### 15.2 Rationale

**Why Skia over Cairo**

* Superior text rendering (subpixel, hinting, full Unicode) without Pango
* Built-in image filters (blur, shadow) for focus/highlight animations
* Path boolean ops (union, intersect) for morphing shapes
* Optional GPU backend available without rewriting the renderer

**Why tree-sitter over language-specific parsers**

* Single API across Python, C, and Java
* Fast, incremental, and error-tolerant
* Produces concrete syntax trees useful for token-level animation

**Why build from scratch instead of using Manim**

* Full control over the semantic-first API
* Native support for multi-format output (16:9 + 9:16) without fighting
  framework assumptions
* Freedom to design the execution engine (Section 11) directly into the
  core, not as a layer on top

### 15.3 Rendering Pipeline

```
Scene.construct()
  → emits Animation objects (duration, easing, target mobjects)
  → Renderer ticks at format.fps
  → each Animation.interpolate(t) mutates mobject state
  → Mobjects draw to a Skia surface
  → frame bytes piped to FFmpeg → video file
```

### 15.4 Installation

```bash
uv add skia-python pyglet ffmpeg-python numpy pygments tree-sitter pydantic
```

---

## 16. Extensibility

### Plugin System

Allow users to add:

* New visual primitives
* New language adapters
* Custom animations
* Domain-specific visualizations

---

## 17. Risks

* Overengineering early
* Trying to fully simulate execution too soon
* Poor API usability
* Visual clutter in complex scenes
* Coordinate system / format decisions that are expensive to revisit later

---

## 18. Roadmap

### Phase 1 (Core)

* Rendering + Scene engine
* CodeBlock
* Basic animations
* Camera

### Phase 2 (Python)

* Variables
* Lists
* Functions
* NumPy basics
* Plot visuals

### Phase 3 (C)

* Memory model
* Pointers
* Linked structures

### Phase 4 (Java)

* Objects
* Classes
* Inheritance

### Phase 5 (Advanced)

* Execution engine
* AST-based animations
* Algorithm templates

---

## 19. Guiding Principle

The framework should function as:

> A programmable visual language for explaining computation.

Not just drawing code, but expressing:

* how it executes
* how data flows
* how structure evolves

---

## 20. Final Notes

If executed well, this framework becomes:

* a teaching tool
* a content creation engine
* a collaborative platform for your programming club

The real leverage comes not just from the engine, but from building a **library of reusable educational scenes** over time.
