// Code-block tokenization, addressing, and color mapping (task 8.1).
//
// This module holds the pure, backend-agnostic logic behind the syntax-
// highlighted Code_Block primitive (Requirement 7): it tokenizes source code
// for the supported language set {C, C++, Java, Python} via Prism, maps each
// token to a color, and arranges tokens into addressable lines. Source text is
// never altered here — concatenating the produced tokens line-by-line (joined
// with "\n") reproduces the original source verbatim (Requirement 7.6). An
// unsupported language identifier yields a single-color plain-text tokenization
// that is still fully addressable (Requirement 7.5).
//
// The `CodeBlock` class itself lives in `primitive.ts` (it extends `Primitive`);
// keeping this logic in a separate, dependency-light module avoids a circular
// import with the primitive hierarchy and lets the tokenizer be tested in
// isolation. See design.md "Code Block".

import type { RGBA } from "@core/index";

// Prism is the syntax-highlighting library. We use only its low-level
// `tokenize(source, grammar)` entry point, which returns a structured token
// stream (strings and `Token`s with nested content) that maps cleanly onto our
// per-token color model — far more directly than an HTML-string highlighter.
// The grammar component files register their languages onto the shared Prism
// instance as a side effect; `prism-cpp` extends `prism-c`, so `c` is imported
// first.
import * as Prism from "prismjs";
import "prismjs/components/prism-c.js";
import "prismjs/components/prism-cpp.js";
import "prismjs/components/prism-java.js";
import "prismjs/components/prism-python.js";

/**
 * The set of language identifiers Vivace highlights (Requirement 7.1). Any
 * identifier outside this set is rendered as plain text while remaining
 * addressable (Requirement 7.5).
 */
export const SUPPORTED_LANGUAGES = ["c", "cpp", "java", "python"] as const;

/** A language identifier known to be in {@link SUPPORTED_LANGUAGES}. */
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/** Narrow an arbitrary language identifier to a {@link SupportedLanguage}. */
export function isSupportedLanguage(language: string): language is SupportedLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(language);
}

/**
 * A single addressable token: the text of one highlighted run, located by its
 * zero-based line index and zero-based position within that line, ordered left
 * to right (Requirement 7.4), plus the color highlighting assigns to it.
 */
export interface CodeToken {
  lineIndex: number;
  tokenIndex: number;
  text: string;
  color: RGBA;
}

/**
 * A single addressable line: its zero-based index (top to bottom, Requirement
 * 7.3) and the tokens it contains, in left-to-right order. A blank line has
 * zero tokens.
 */
export interface CodeLine {
  index: number;
  tokens: CodeToken[];
}

/** The default color for plain (un-highlighted) text and unknown token types. */
const PLAIN_COLOR: RGBA = { r: 235, g: 235, b: 235, a: 1 };

/**
 * Color assigned to each Prism token type (and common aliases). The palette is
 * a conventional dark-theme scheme; unknown types fall back to the inherited /
 * plain color so every token always has a color.
 */
const TOKEN_COLORS: Readonly<Record<string, RGBA>> = {
  comment: { r: 106, g: 153, b: 85, a: 1 },
  prolog: { r: 106, g: 153, b: 85, a: 1 },
  doctype: { r: 106, g: 153, b: 85, a: 1 },
  cdata: { r: 106, g: 153, b: 85, a: 1 },

  keyword: { r: 197, g: 134, b: 192, a: 1 },
  "control-flow": { r: 197, g: 134, b: 192, a: 1 },
  macro: { r: 197, g: 134, b: 192, a: 1 },
  directive: { r: 197, g: 134, b: 192, a: 1 },
  "directive-hash": { r: 197, g: 134, b: 192, a: 1 },

  boolean: { r: 86, g: 156, b: 214, a: 1 },
  number: { r: 181, g: 206, b: 168, a: 1 },

  string: { r: 206, g: 145, b: 120, a: 1 },
  char: { r: 206, g: 145, b: 120, a: 1 },
  "string-interpolation": { r: 206, g: 145, b: 120, a: 1 },
  "triple-quoted-string": { r: 206, g: 145, b: 120, a: 1 },

  function: { r: 220, g: 220, b: 170, a: 1 },
  "function-definition": { r: 220, g: 220, b: 170, a: 1 },
  method: { r: 220, g: 220, b: 170, a: 1 },

  "class-name": { r: 78, g: 201, b: 176, a: 1 },
  builtin: { r: 78, g: 201, b: 176, a: 1 },

  constant: { r: 100, g: 149, b: 237, a: 1 },
  symbol: { r: 100, g: 149, b: 237, a: 1 },

  property: { r: 156, g: 220, b: 254, a: 1 },
  parameter: { r: 156, g: 220, b: 254, a: 1 },

  operator: { r: 212, g: 212, b: 212, a: 1 },
  punctuation: { r: 212, g: 212, b: 212, a: 1 },
  decorator: { r: 220, g: 220, b: 170, a: 1 },
  annotation: { r: 220, g: 220, b: 170, a: 1 },
};

/** A contiguous run of source text with a resolved highlight color. */
interface Segment {
  text: string;
  color: RGBA;
}

/**
 * Resolve the color for a Prism token from its type, then its alias(es),
 * falling back to the inherited color of the enclosing context.
 */
function resolveColor(
  type: string | undefined,
  alias: string | string[] | undefined,
  fallback: RGBA,
): RGBA {
  if (type !== undefined && TOKEN_COLORS[type] !== undefined) {
    return TOKEN_COLORS[type];
  }
  if (alias !== undefined) {
    const aliases = Array.isArray(alias) ? alias : [alias];
    for (const a of aliases) {
      if (TOKEN_COLORS[a] !== undefined) {
        return TOKEN_COLORS[a];
      }
    }
  }
  return fallback;
}

/**
 * Flatten a Prism token stream into a flat list of colored text segments, in
 * source order. Nested token content inherits its enclosing token's color when
 * its own type has no dedicated color. The concatenation of all segment texts
 * equals the original source exactly (no characters added or dropped).
 */
function flattenStream(
  stream: Array<string | Prism.Token>,
  inheritedColor: RGBA,
  out: Segment[],
): void {
  for (const node of stream) {
    if (typeof node === "string") {
      if (node.length > 0) {
        out.push({ text: node, color: inheritedColor });
      }
      continue;
    }
    const color = resolveColor(node.type, node.alias, inheritedColor);
    const content = node.content;
    if (typeof content === "string") {
      if (content.length > 0) {
        out.push({ text: content, color });
      }
    } else if (Array.isArray(content)) {
      flattenStream(content, color, out);
    } else {
      // A single nested Token.
      flattenStream([content], color, out);
    }
  }
}

/**
 * Arrange colored segments into addressable lines, splitting on "\n". A segment
 * that spans newlines is divided so no token crosses a line boundary; empty
 * fragments (e.g. between consecutive newlines) contribute no token. The result
 * always contains exactly `numberOfNewlines + 1` lines — including a single
 * empty line for empty input.
 */
function segmentsToLines(segments: Segment[]): CodeLine[] {
  const lines: CodeLine[] = [];
  let lineIndex = 0;
  let tokenIndex = 0;
  let currentTokens: CodeToken[] = [];

  const finishLine = (): void => {
    lines.push({ index: lineIndex, tokens: currentTokens });
    lineIndex += 1;
    tokenIndex = 0;
    currentTokens = [];
  };

  for (const segment of segments) {
    const parts = segment.text.split("\n");
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (part.length > 0) {
        currentTokens.push({ lineIndex, tokenIndex, text: part, color: segment.color });
        tokenIndex += 1;
      }
      // Every part except the last was terminated by a newline in the source.
      if (i < parts.length - 1) {
        finishLine();
      }
    }
  }
  // Emit the final (or only) line, which has no trailing newline.
  finishLine();
  return lines;
}

/**
 * Tokenize source as plain text: each line becomes a single plain-colored token
 * (or zero tokens when the line is empty), preserving the text verbatim. Used
 * for unsupported language identifiers (Requirement 7.5) and as a safe fallback.
 */
function plainLines(source: string): CodeLine[] {
  return source.split("\n").map((text, index) => ({
    index,
    tokens:
      text.length > 0
        ? [{ lineIndex: index, tokenIndex: 0, text, color: PLAIN_COLOR }]
        : [],
  }));
}

/** Recursively freeze a line and its tokens so produced lines are immutable. */
function freezeLines(lines: CodeLine[]): CodeLine[] {
  for (const line of lines) {
    for (const token of line.tokens) {
      Object.freeze(token);
      Object.freeze(token.color);
    }
    Object.freeze(line.tokens);
    Object.freeze(line);
  }
  return Object.freeze(lines) as CodeLine[];
}

/**
 * Tokenize `source` for `language` into addressable, immutable lines.
 *
 * - For a supported language, Prism produces syntax-highlighted tokens, each
 *   mapped to a color (Requirements 7.1, 7.2).
 * - For any other identifier, the source is tokenized as single-color plain
 *   text while remaining fully addressable (Requirement 7.5).
 * - Either way the source is preserved verbatim, the line count equals
 *   `numberOfNewlines + 1`, and empty source yields exactly one empty line
 *   (Requirements 7.3, 7.6, 7.8).
 */
export function tokenizeSource(source: string, language: string): CodeLine[] {
  if (isSupportedLanguage(language)) {
    const grammar = Prism.languages[language];
    if (grammar !== undefined) {
      const stream = Prism.tokenize(source, grammar);
      const segments: Segment[] = [];
      flattenStream(stream, PLAIN_COLOR, segments);
      return freezeLines(segmentsToLines(segments));
    }
  }
  return freezeLines(plainLines(source));
}
