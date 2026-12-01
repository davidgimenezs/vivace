// Visual primitive hierarchy.
//
// Primitives are the drawable building blocks of a scene (Requirement 6.1):
// Text, Shape, Arrow, and Container, plus the syntax-highlighted CodeBlock
// (Requirement 7, fully implemented in task 8.1; a minimal shell here).
//
// Each primitive carries the animatable PrimitiveState (position in logical
// units, opacity, scale, rotation) and knows how to express itself as a list of
// backend-agnostic `DrawCommand`s via `toDrawCommands(base)`. The scene engine
// resolves a primitive's state at a given time (applying animation
// contributions) and passes that resolved state as `base`, so the same
// primitive geometry can be rendered under different transforms. Primitives
// never touch a rendering backend directly. See design.md "Primitive
// Hierarchy" and "Scene Engine".

import type { LocalizedError, PrimitiveState, Result, RGBA, Stroke, Vec2 } from "@core/index";
import { err, localizedError, ok } from "@core/index";
import type { DrawCommand } from "@render/index";
import type { CodeLine, CodeToken } from "./code-block";
import { tokenizeSource } from "./code-block";

/** Discriminator identifying a concrete primitive kind. */
export type PrimitiveType = "text" | "shape" | "arrow" | "container" | "code";

/** The geometric kind of a {@link ShapePrimitive}. */
export type ShapeKind = "rect" | "ellipse";

/**
 * Default attributes a primitive is initialized with on creation
 * (Requirement 6.6): the logical origin, full opacity, unit scale, and zero
 * rotation.
 */
export const DEFAULT_POSITION: Vec2 = { x: 0, y: 0 };
export const DEFAULT_OPACITY = 1.0;
export const DEFAULT_SCALE = 1.0;
export const DEFAULT_ROTATION = 0.0;

/** A neutral light color used as the default for text/strokes. */
const DEFAULT_COLOR: RGBA = { r: 235, g: 235, b: 235, a: 1 };

/** Options common to every primitive: an optional id and initial state. */
export interface PrimitiveOptions {
  /** Stable identifier; generated when omitted. */
  id?: string;
  position?: Vec2;
  opacity?: number;
  scale?: number;
  rotation?: number;
}

let idCounter = 0;

/** Generate a stable, scene-unique id for a new primitive. */
function generateId(type: PrimitiveType): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return `${type}-${cryptoObj.randomUUID()}`;
  }
  idCounter += 1;
  return `${type}-${idCounter}`;
}

/** Multiply a color's alpha by `factor`, clamped implicitly by callers' inputs. */
function withColorOpacity(color: RGBA, factor: number): RGBA {
  return { r: color.r, g: color.g, b: color.b, a: color.a * factor };
}

/** Apply an opacity factor to a stroke's color. */
function withStrokeOpacity(stroke: Stroke, factor: number): Stroke {
  return { color: withColorOpacity(stroke.color, factor), widthUnits: stroke.widthUnits };
}

/**
 * Map a local offset to an absolute logical point: scale it, rotate it by
 * `rotationDeg` (degrees, counter-clockwise in logical space), then translate
 * by `origin`. Used to resolve arrow endpoints under the primitive's transform.
 */
function transformOffset(origin: Vec2, offset: Vec2, scale: number, rotationDeg: number): Vec2 {
  const sx = offset.x * scale;
  const sy = offset.y * scale;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: origin.x + sx * cos - sy * sin,
    y: origin.y + sx * sin + sy * cos,
  };
}

/** Return a copy of `cmd` with every color's alpha multiplied by `factor`. */
export function scaleCommandOpacity(cmd: DrawCommand, factor: number): DrawCommand {
  switch (cmd.kind) {
    case "text":
      return { ...cmd, color: withColorOpacity(cmd.color, factor) };
    case "rect":
      return {
        ...cmd,
        fill: cmd.fill ? withColorOpacity(cmd.fill, factor) : null,
        stroke: cmd.stroke ? withStrokeOpacity(cmd.stroke, factor) : null,
      };
    case "ellipse":
      return {
        ...cmd,
        fill: cmd.fill ? withColorOpacity(cmd.fill, factor) : null,
        stroke: cmd.stroke ? withStrokeOpacity(cmd.stroke, factor) : null,
      };
    case "path":
      return {
        ...cmd,
        fill: cmd.fill ? withColorOpacity(cmd.fill, factor) : null,
        stroke: cmd.stroke ? withStrokeOpacity(cmd.stroke, factor) : null,
      };
    case "arrow":
      return { ...cmd, stroke: withStrokeOpacity(cmd.stroke, factor) };
  }
}

/**
 * Base class for all visual primitives.
 *
 * Holds the identity (`id`, `type`) and the animatable {@link PrimitiveState}
 * (position, opacity, scale, rotation), all initialized to their defaults
 * (Requirement 6.6). Subclasses override {@link toDrawCommands} to express
 * themselves as backend-agnostic draw commands; the default implementation
 * emits nothing.
 */
export class Primitive {
  readonly id: string;
  readonly type: PrimitiveType;

  /** Position in logical units (Requirement 6.3). */
  position: Vec2;
  /** Opacity in [0.0, 1.0]. */
  opacity: number;
  /** Scale factor. */
  scale: number;
  /** Rotation in degrees, normally within [0.0, 360.0). */
  rotation: number;

  constructor(type: PrimitiveType, options: PrimitiveOptions = {}) {
    this.type = type;
    this.id = options.id ?? generateId(type);
    const pos = options.position ?? DEFAULT_POSITION;
    this.position = { x: pos.x, y: pos.y };
    this.opacity = options.opacity ?? DEFAULT_OPACITY;
    this.scale = options.scale ?? DEFAULT_SCALE;
    this.rotation = options.rotation ?? DEFAULT_ROTATION;
  }

  /** A fresh snapshot of this primitive's current animatable state. */
  state(): PrimitiveState {
    return {
      position: { x: this.position.x, y: this.position.y },
      opacity: this.opacity,
      scale: this.scale,
      rotation: this.rotation,
    };
  }

  /**
   * Express this primitive as backend-agnostic draw commands in logical units,
   * rendered with the resolved state `base`. Overridden by each concrete
   * primitive; the base implementation emits nothing.
   */
  toDrawCommands(_base: PrimitiveState): DrawCommand[] {
    return [];
  }
}

/** Options for a {@link TextPrimitive}. */
export interface TextOptions extends PrimitiveOptions {
  text: string;
  /** Font size in logical units. */
  sizeUnits?: number;
  color?: RGBA;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
}

/** A run of text centered on its logical-space position. */
export class TextPrimitive extends Primitive {
  text: string;
  sizeUnits: number;
  color: RGBA;
  fontFamily: string;
  bold: boolean;
  italic: boolean;

  constructor(options: TextOptions) {
    super("text", options);
    this.text = options.text;
    this.sizeUnits = options.sizeUnits ?? 0.5;
    this.color = options.color ?? DEFAULT_COLOR;
    this.fontFamily = options.fontFamily ?? "sans-serif";
    this.bold = options.bold ?? false;
    this.italic = options.italic ?? false;
  }

  toDrawCommands(base: PrimitiveState): DrawCommand[] {
    return [
      {
        kind: "text",
        pos: { x: base.position.x, y: base.position.y },
        text: this.text,
        sizeUnits: this.sizeUnits * base.scale,
        color: withColorOpacity(this.color, base.opacity),
        fontFamily: this.fontFamily,
        bold: this.bold,
        italic: this.italic,
        align: "center",
      },
    ];
  }
}

/** Options for a {@link ShapePrimitive}. */
export interface ShapeOptions extends PrimitiveOptions {
  shape: ShapeKind;
  /** Bounding-box size in logical units. */
  size?: { width: number; height: number };
  fill?: RGBA | null;
  stroke?: Stroke | null;
}

/** A rectangle or ellipse centered on its logical-space position. */
export class ShapePrimitive extends Primitive {
  shape: ShapeKind;
  size: { width: number; height: number };
  fill: RGBA | null;
  stroke: Stroke | null;

  constructor(options: ShapeOptions) {
    super("shape", options);
    this.shape = options.shape;
    this.size = options.size ?? { width: 1, height: 1 };
    this.fill = options.fill ?? null;
    this.stroke = options.stroke ?? { color: DEFAULT_COLOR, widthUnits: 0.04 };
  }

  toDrawCommands(base: PrimitiveState): DrawCommand[] {
    const fill = this.fill ? withColorOpacity(this.fill, base.opacity) : null;
    const stroke = this.stroke
      ? { color: withColorOpacity(this.stroke.color, base.opacity), widthUnits: this.stroke.widthUnits * base.scale }
      : null;
    const pos = { x: base.position.x, y: base.position.y };

    if (this.shape === "rect") {
      return [
        {
          kind: "rect",
          pos,
          widthUnits: this.size.width * base.scale,
          heightUnits: this.size.height * base.scale,
          fill,
          stroke,
          rotationDeg: base.rotation,
        },
      ];
    }
    return [
      {
        kind: "ellipse",
        pos,
        rxUnits: (this.size.width / 2) * base.scale,
        ryUnits: (this.size.height / 2) * base.scale,
        fill,
        stroke,
      },
    ];
  }
}

/** Options for an {@link ArrowPrimitive}. */
export interface ArrowOptions extends PrimitiveOptions {
  /** Tail offset from the primitive's position, in logical units. */
  fromOffset?: Vec2;
  /** Head offset from the primitive's position, in logical units. */
  toOffset?: Vec2;
  stroke?: Stroke;
  /** Arrowhead size in logical units. */
  headSizeUnits?: number;
}

/** An arrow (line with a triangular head) between two offsets of its position. */
export class ArrowPrimitive extends Primitive {
  fromOffset: Vec2;
  toOffset: Vec2;
  stroke: Stroke;
  headSizeUnits: number;

  constructor(options: ArrowOptions = {}) {
    super("arrow", options);
    this.fromOffset = options.fromOffset ?? { x: 0, y: 0 };
    this.toOffset = options.toOffset ?? { x: 1, y: 0 };
    this.stroke = options.stroke ?? { color: DEFAULT_COLOR, widthUnits: 0.05 };
    this.headSizeUnits = options.headSizeUnits ?? 0.25;
  }

  toDrawCommands(base: PrimitiveState): DrawCommand[] {
    const from = transformOffset(base.position, this.fromOffset, base.scale, base.rotation);
    const to = transformOffset(base.position, this.toOffset, base.scale, base.rotation);
    return [
      {
        kind: "arrow",
        from,
        to,
        stroke: { color: withColorOpacity(this.stroke.color, base.opacity), widthUnits: this.stroke.widthUnits * base.scale },
        headSizeUnits: this.headSizeUnits * base.scale,
      },
    ];
  }
}

/** Options for a {@link ContainerPrimitive}. */
export interface ContainerOptions extends PrimitiveOptions {
  children?: Primitive[];
}

/**
 * A group of child primitives. Composes its children's draw commands and folds
 * its own resolved opacity into them. Container translation (moving every
 * descendant by the same vector, Requirement 6.4) is performed by the scene
 * engine's `movePrimitive`; per-child animated state is resolved by the engine
 * tree walk, so this method composes children from their own authored state.
 */
export class ContainerPrimitive extends Primitive {
  children: Primitive[];

  constructor(options: ContainerOptions = {}) {
    super("container", options);
    this.children = options.children ?? [];
  }

  toDrawCommands(base: PrimitiveState): DrawCommand[] {
    const commands: DrawCommand[] = [];
    for (const child of this.children) {
      commands.push(...child.toDrawCommands(child.state()));
    }
    if (base.opacity >= 1) {
      return commands;
    }
    return commands.map((cmd) => scaleCommandOpacity(cmd, base.opacity));
  }
}

/** Options for a {@link CodeBlock}. */
export interface CodeBlockOptions extends PrimitiveOptions {
  source?: string;
  language?: string;
  /** Glyph size in logical units for rendered code (defaults to 0.4). */
  sizeUnits?: number;
  /** Monospace font family for rendered code. */
  fontFamily?: string;
}

/**
 * A syntax-highlighted code block (Requirement 7).
 *
 * Holds the source code verbatim and a language identifier, and exposes its
 * source as addressable {@link CodeLine}s and {@link CodeToken}s. Tokenization
 * is performed once at construction (and re-run when {@link setSource} /
 * {@link setLanguage} change the inputs): a supported language is highlighted
 * via Prism, an unsupported identifier renders as addressable plain text
 * (Requirement 7.5). The original source — including line breaks and
 * indentation — is never altered (Requirement 7.6), and out-of-range line/token
 * requests return a localized error without mutating any content
 * (Requirements 7.7, 7.8).
 */
export class CodeBlock extends Primitive {
  /** The source code, preserved exactly as provided (Requirement 7.6). */
  readonly source: string;
  /** The language identifier the source is highlighted as. */
  readonly language: string;
  /** The source arranged into addressable, immutable lines (Requirement 7.3). */
  readonly lines: CodeLine[];
  /** Glyph size in logical units used when rendering each token. */
  readonly sizeUnits: number;
  /** Monospace font family used when rendering. */
  readonly fontFamily: string;

  constructor(options: CodeBlockOptions = {}) {
    super("code", options);
    this.source = options.source ?? "";
    this.language = options.language ?? "python";
    this.sizeUnits = options.sizeUnits ?? 0.4;
    this.fontFamily = options.fontFamily ?? "monospace";
    this.lines = tokenizeSource(this.source, this.language);
  }

  /** Return a new {@link CodeBlock} with the given source, re-tokenized. */
  setSource(source: string): CodeBlock {
    return new CodeBlock({
      id: this.id,
      position: this.position,
      opacity: this.opacity,
      scale: this.scale,
      rotation: this.rotation,
      source,
      language: this.language,
      sizeUnits: this.sizeUnits,
      fontFamily: this.fontFamily,
    });
  }

  /** Return a new {@link CodeBlock} with the given language, re-tokenized. */
  setLanguage(language: string): CodeBlock {
    return new CodeBlock({
      id: this.id,
      position: this.position,
      opacity: this.opacity,
      scale: this.scale,
      rotation: this.rotation,
      source: this.source,
      language,
      sizeUnits: this.sizeUnits,
      fontFamily: this.fontFamily,
    });
  }

  /**
   * The number of addressable lines (Requirement 7.3). Empty source has exactly
   * one line (Requirement 7.8); otherwise the count is `numberOfNewlines + 1`.
   */
  lineCount(): number {
    return this.lines.length;
  }

  /**
   * Return the addressable line at zero-based `index`, or a localized
   * out-of-range error if `index` is not in `[0, lineCount - 1]`
   * (Requirements 7.3, 7.7). Never mutates content.
   */
  getLine(index: number): Result<CodeLine, LocalizedError> {
    if (!Number.isInteger(index) || index < 0 || index >= this.lines.length) {
      return err(
        localizedError("error.codeBlock.lineOutOfRange", {
          index: String(index),
          lineCount: String(this.lines.length),
        }),
      );
    }
    return ok(this.lines[index]);
  }

  /**
   * Return the addressable token at zero-based (`line`, `token`), or a localized
   * out-of-range error if the line index or the token position is outside the
   * addressable range — including any token request on the single line of an
   * empty code block (Requirements 7.4, 7.7, 7.8). Never mutates content.
   */
  getToken(line: number, token: number): Result<CodeToken, LocalizedError> {
    if (!Number.isInteger(line) || line < 0 || line >= this.lines.length) {
      return err(
        localizedError("error.codeBlock.lineOutOfRange", {
          index: String(line),
          lineCount: String(this.lines.length),
        }),
      );
    }
    const tokens = this.lines[line].tokens;
    if (!Number.isInteger(token) || token < 0 || token >= tokens.length) {
      return err(
        localizedError("error.codeBlock.tokenOutOfRange", {
          index: String(line),
          token: String(token),
        }),
      );
    }
    return ok(tokens[token]);
  }

  /**
   * Express the code block as backend-agnostic draw commands: one centered text
   * command per token, laid out on a monospaced grid (lines stacked downward,
   * tokens advanced by their character width). Coordinates are in logical units
   * relative to the resolved base position; opacity and scale fold into the
   * emitted commands like every other primitive.
   */
  toDrawCommands(base: PrimitiveState): DrawCommand[] {
    const commands: DrawCommand[] = [];
    const glyph = this.sizeUnits * base.scale;
    // Monospace advance width and line height as fractions of the glyph size.
    const advance = glyph * 0.6;
    const lineHeight = glyph * 1.2;

    for (const line of this.lines) {
      let column = 0;
      const y = base.position.y - line.index * lineHeight;
      for (const tok of line.tokens) {
        const x = base.position.x + (column + tok.text.length / 2) * advance;
        commands.push({
          kind: "text",
          pos: { x, y },
          text: tok.text,
          sizeUnits: glyph,
          color: withColorOpacity(tok.color, base.opacity),
          fontFamily: this.fontFamily,
          bold: false,
          italic: false,
          align: "center",
        });
        column += tok.text.length;
      }
    }
    return commands;
  }
}
