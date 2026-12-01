// Unit tests for per-language syntax highlighting (task 8.5).
//
// Assert that representative tokens are highlighted for each language in the
// supported set {C, C++, Java, Python}: keywords, numbers, strings, function
// names, and class names each receive their distinct (non-plain) color, while
// an unsupported language identifier renders as plain text. See design.md
// "Code Block" and "Testing Strategy". (Requirements 7.1, 7.2)

import { describe, it, expect } from "vitest";
import type { RGBA } from "@core/index";
import { tokenizeSource, type CodeLine } from "./code-block";

// The palette assigned by `code-block.ts` to each token category. These mirror
// the conventional dark-theme scheme used by the implementation; a token being
// painted one of these colors (rather than the plain color) is the observable
// evidence that highlighting was applied.
const KEYWORD: RGBA = { r: 197, g: 134, b: 192, a: 1 };
const STRING: RGBA = { r: 206, g: 145, b: 120, a: 1 };
const NUMBER: RGBA = { r: 181, g: 206, b: 168, a: 1 };
const FUNCTION: RGBA = { r: 220, g: 220, b: 170, a: 1 };
const CLASS_NAME: RGBA = { r: 78, g: 201, b: 176, a: 1 };
const PLAIN: RGBA = { r: 235, g: 235, b: 235, a: 1 };

/** Find the first token whose text exactly equals `text`, across all lines. */
function findToken(lines: CodeLine[], text: string) {
  for (const line of lines) {
    for (const token of line.tokens) {
      if (token.text === text) {
        return token;
      }
    }
  }
  return undefined;
}

/**
 * Assert that the (first) token with exactly `text` exists and is painted
 * `expected` — i.e. it was highlighted as the intended category, distinct from
 * plain text.
 */
function expectHighlighted(lines: CodeLine[], text: string, expected: RGBA): void {
  const token = findToken(lines, text);
  expect(token, `expected a token with text ${JSON.stringify(text)}`).toBeDefined();
  expect(token?.color).toEqual(expected);
  // A highlighted token is, by definition, not painted the plain-text color.
  expect(token?.color).not.toEqual(PLAIN);
}

describe("Per-language syntax highlighting (Req 7.1, 7.2)", () => {
  it("highlights representative C tokens", () => {
    const lines = tokenizeSource(
      '#include <stdio.h>\nint main(void) {\n    return 0;\n}',
      "c",
    );

    expectHighlighted(lines, "int", KEYWORD);
    expectHighlighted(lines, "return", KEYWORD);
    expectHighlighted(lines, "main", FUNCTION);
    expectHighlighted(lines, "0", NUMBER);
    expectHighlighted(lines, "<stdio.h>", STRING);
  });

  it("highlights representative C++ tokens", () => {
    const lines = tokenizeSource(
      "#include <iostream>\nint main() { return 42; }",
      "cpp",
    );

    expectHighlighted(lines, "int", KEYWORD);
    expectHighlighted(lines, "return", KEYWORD);
    expectHighlighted(lines, "main", FUNCTION);
    expectHighlighted(lines, "42", NUMBER);
  });

  it("highlights representative Java tokens", () => {
    const lines = tokenizeSource('public class Main { int x = 42; }', "java");

    expectHighlighted(lines, "public", KEYWORD);
    expectHighlighted(lines, "class", KEYWORD);
    expectHighlighted(lines, "Main", CLASS_NAME);
    expectHighlighted(lines, "42", NUMBER);
  });

  it("highlights representative Python tokens", () => {
    const lines = tokenizeSource('def greet(name):\n    return 42', "python");

    expectHighlighted(lines, "def", KEYWORD);
    expectHighlighted(lines, "return", KEYWORD);
    expectHighlighted(lines, "greet", FUNCTION);
    expectHighlighted(lines, "42", NUMBER);
  });

  it("renders an unsupported language as plain (un-highlighted) text", () => {
    // The same C-like source under an unsupported identifier yields a single
    // plain-colored token per line — nothing is highlighted (Req 7.5 context).
    const lines = tokenizeSource("int x = 42;", "rust");

    const token = findToken(lines, "int x = 42;");
    expect(token).toBeDefined();
    expect(token?.color).toEqual(PLAIN);
  });
});
