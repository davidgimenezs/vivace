// Property-based tests for the Code_Block tokenization, addressing, and request
// validation (tasks 8.2, 8.3, 8.4).
//
// Validates three correctness properties from design.md "Correctness
// Properties" against the `CodeBlock` primitive and its underlying
// `tokenizeSource`:
//   - Property 11 (Req 7.6): source is preserved verbatim;
//   - Property 12 (Req 7.3, 7.4, 7.5): addressing is well-formed for any
//     language, supported or not;
//   - Property 13 (Req 7.7, 7.8): out-of-range and empty-block requests error
//     without mutating content.
// Placed next to the implementation so regressions surface early. Each property
// runs at least 100 fast-check iterations (200 here).

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { isOk, isErr } from "@core/index";
import type { RGBA } from "@core/index";
import { CodeBlock } from "./primitive";
import { isSupportedLanguage, type CodeLine } from "./code-block";

const NUM_RUNS = 200;

// The plain (un-highlighted) color the implementation assigns to every token of
// an unsupported language. Used to confirm Req 7.5 "rendered as plain text".
const PLAIN: RGBA = { r: 235, g: 235, b: 235, a: 1 };

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/** A language identifier from the supported set {C, C++, Java, Python}. */
const supportedLanguage = fc.constantFrom("c", "cpp", "java", "python");

/**
 * A language identifier outside the supported set, including near-misses
 * (case variants), other real languages, and arbitrary text. Combined with the
 * supported set below to exercise "any language identifier".
 */
const unsupportedLanguage = fc.oneof(
  fc.constantFrom("rust", "go", "ruby", "haskell", "plaintext", "JAVA", "Python", "c++", ""),
  fc.string(),
);

/** Any language identifier, supported or not (Property 12 quantifies over this). */
const anyLanguage = fc.oneof(supportedLanguage, unsupportedLanguage);

/**
 * A single line fragment: code-like tokens, indentation, blank content, and
 * multi-byte / Unicode text. Joined with "\n" below to build realistic
 * multi-line sources.
 */
const lineFragment = fc.oneof(
  fc.constantFrom(
    "int main(void) {",
    "    return 0;",
    "}",
    "def greet(name):",
    "public class Main {",
    "x = 42;",
    "// a comment",
    "#include <stdio.h>",
    'printf("hi");',
    "",
    "   ",
    "\t\tindented",
    "héllo wörld 日本語 😀",
  ),
  fc.string(),
);

/**
 * A source string. Mixes arbitrary text, structured multi-line code (with mixed
 * indentation and Unicode), and notable explicit edge cases: empty, lone and
 * doubled newlines, blank lines with whitespace, and leading/trailing newlines.
 */
const sourceArb = fc.oneof(
  fc.string(),
  fc.array(lineFragment, { maxLength: 8 }).map((parts) => parts.join("\n")),
  fc.constantFrom(
    "",
    "\n",
    "\n\n",
    "  \n\t\n  ",
    "int x = 0;\n",
    "line1\nline2\nline3",
    "héllo\n  wörld\n\t日本語 😀\n",
    "trailing newline\n",
    "\nleading newline",
  ),
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Reconstruct source text by concatenating each line's token texts in order, joined by "\n". */
function reconstruct(lines: readonly CodeLine[]): string {
  return lines.map((line) => line.tokens.map((t) => t.text).join("")).join("\n");
}

/** A stable, comparable snapshot of a block's content (source + addressable lines). */
function contentSnapshot(block: CodeBlock): string {
  return JSON.stringify({ source: block.source, lines: block.lines });
}

// ---------------------------------------------------------------------------
// Property 11 — verbatim source preservation (task 8.2)
// ---------------------------------------------------------------------------

describe("Code block verbatim source preservation — property-based", () => {
  // Feature: vivace-core, Property 11: Code block source is preserved verbatim
  // For any source string and any language identifier, reconstructing the text
  // from the Code_Block's lines and tokens (in order) reproduces the original
  // source exactly, including line breaks and indentation.
  // Validates: Requirements 7.6
  it("Property 11: reconstruction from lines and tokens reproduces the source exactly", () => {
    fc.assert(
      fc.property(sourceArb, anyLanguage, (source, language) => {
        const block = new CodeBlock({ source, language });

        // The stored source is retained byte-for-byte (Req 7.6) ...
        expect(block.source).toBe(source);
        // ... and is fully recoverable from the addressable lines/tokens,
        // including every line break and indentation character.
        expect(reconstruct(block.lines)).toBe(source);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 12 — well-formed addressing for any language (task 8.3)
// ---------------------------------------------------------------------------

describe("Code block addressing well-formedness — property-based", () => {
  // Feature: vivace-core, Property 12: Code block addressing is well-formed for any language
  // For any source string and any language identifier (supported or not), the
  // Code_Block exposes exactly numberOfNewlines + 1 lines indexed contiguously
  // 0..lineCount-1 top-to-bottom, and within each line tokens are indexed
  // contiguously 0..n-1 left-to-right; unsupported languages still expose this
  // addressing while rendering as plain text.
  // Validates: Requirements 7.3, 7.4, 7.5
  it("Property 12: exposes contiguous, in-range line and token addressing", () => {
    fc.assert(
      fc.property(sourceArb, anyLanguage, (source, language) => {
        const block = new CodeBlock({ source, language });

        // Exactly numberOfNewlines + 1 lines (Req 7.3, 7.8).
        const expectedLineCount = source.split("\n").length;
        expect(block.lineCount()).toBe(expectedLineCount);
        expect(block.lines.length).toBe(expectedLineCount);

        block.lines.forEach((line, lineArrayPos) => {
          // Lines are indexed contiguously 0..lineCount-1, top to bottom.
          expect(line.index).toBe(lineArrayPos);
          // Every line index is addressable and returns that exact line.
          const lineResult = block.getLine(lineArrayPos);
          expect(isOk(lineResult)).toBe(true);
          if (isOk(lineResult)) {
            expect(lineResult.value).toBe(line);
          }

          line.tokens.forEach((token, tokenArrayPos) => {
            // Tokens are indexed contiguously 0..n-1, left to right, and each
            // carries its own (lineIndex, tokenIndex) address (Req 7.4).
            expect(token.tokenIndex).toBe(tokenArrayPos);
            expect(token.lineIndex).toBe(line.index);
            const tokenResult = block.getToken(lineArrayPos, tokenArrayPos);
            expect(isOk(tokenResult)).toBe(true);
            if (isOk(tokenResult)) {
              expect(tokenResult.value).toBe(token);
            }
          });
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: vivace-core, Property 12: Code block addressing is well-formed for any language
  // An unsupported language identifier still exposes addressable lines/tokens
  // while rendering as un-highlighted plain text (Req 7.5).
  // Validates: Requirements 7.3, 7.4, 7.5
  it("Property 12: unsupported languages stay addressable and render as plain text", () => {
    fc.assert(
      fc.property(sourceArb, unsupportedLanguage, (source, language) => {
        // Guard: the arbitrary string could land on a supported id; skip those
        // so this case is genuinely about unsupported identifiers.
        fc.pre(!isSupportedLanguage(language));

        const block = new CodeBlock({ source, language });

        // Addressing is identical to the general case ...
        expect(block.lineCount()).toBe(source.split("\n").length);

        // ... and every token is plain-colored, with each non-empty line
        // collapsing to a single token holding the whole line verbatim.
        block.lines.forEach((line) => {
          for (const token of line.tokens) {
            expect(token.color).toEqual(PLAIN);
          }
        });
        expect(reconstruct(block.lines)).toBe(source);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 13 — out-of-range / empty-block requests error without mutation (task 8.4)
// ---------------------------------------------------------------------------

describe("Code block out-of-range and empty-block requests — property-based", () => {
  // Feature: vivace-core, Property 13: Out-of-range and empty code block requests error without mutation
  // For any Code_Block and any line index or token position outside its
  // addressable range, the request returns a localized error and leaves the
  // Code_Block content unchanged.
  // Validates: Requirements 7.7, 7.8
  it("Property 13: line/token requests succeed iff in range, and never mutate content", () => {
    fc.assert(
      fc.property(
        sourceArb,
        anyLanguage,
        // Candidate indices spanning negatives, in-range, just past the end,
        // far out of range, plus non-integers and NaN (all out of range).
        fc.oneof(
          fc.integer({ min: -1000, max: 1000 }),
          fc.constantFrom(-1, 0, 0.5, -0.5, 1.5, NaN, Infinity, -Infinity),
        ),
        fc.oneof(
          fc.integer({ min: -1000, max: 1000 }),
          fc.constantFrom(-1, 0, 0.5, NaN, Infinity),
        ),
        (source, language, lineCandidate, tokenCandidate) => {
          const block = new CodeBlock({ source, language });
          const before = contentSnapshot(block);
          const lineCount = block.lineCount();

          // --- getLine: ok iff lineCandidate is an integer in [0, lineCount-1].
          const lineInRange =
            Number.isInteger(lineCandidate) && lineCandidate >= 0 && lineCandidate < lineCount;
          const lineResult = block.getLine(lineCandidate);
          if (lineInRange) {
            expect(isOk(lineResult)).toBe(true);
          } else {
            expect(isErr(lineResult)).toBe(true);
            if (isErr(lineResult)) {
              expect(lineResult.error.key).toBe("error.codeBlock.lineOutOfRange");
            }
          }

          // --- getToken: ok iff both the line and the token position are
          //     in-range integers (Req 7.4, 7.7, 7.8).
          const tokensOnLine = lineInRange ? block.lines[lineCandidate].tokens.length : 0;
          const tokenInRange =
            lineInRange &&
            Number.isInteger(tokenCandidate) &&
            tokenCandidate >= 0 &&
            tokenCandidate < tokensOnLine;
          const tokenResult = block.getToken(lineCandidate, tokenCandidate);
          if (tokenInRange) {
            expect(isOk(tokenResult)).toBe(true);
          } else {
            expect(isErr(tokenResult)).toBe(true);
            if (isErr(tokenResult)) {
              // Either the line index or the token position was out of range.
              expect([
                "error.codeBlock.lineOutOfRange",
                "error.codeBlock.tokenOutOfRange",
              ]).toContain(tokenResult.error.key);
            }
          }

          // Neither query mutated the block's content (Req 7.7).
          expect(contentSnapshot(block)).toBe(before);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: vivace-core, Property 13: Out-of-range and empty code block requests error without mutation
  // Empty source exposes exactly one line (index 0) with zero tokens; any token
  // request on that line, or any line index other than 0, returns a localized
  // error and leaves content unchanged (Req 7.8).
  // Validates: Requirements 7.7, 7.8
  it("Property 13: empty source has one empty line; token and non-zero line requests error", () => {
    fc.assert(
      fc.property(
        anyLanguage,
        // Any token position requested on the single empty line.
        fc.integer({ min: -100, max: 100 }),
        // Any line index other than 0 (built so it is never 0).
        fc.integer({ min: 1, max: 100 }).chain((n) => fc.constantFrom(n, -n)),
        (language, tokenPos, nonZeroLine) => {
          const block = new CodeBlock({ source: "", language });
          const before = contentSnapshot(block);

          // Exactly one addressable line at index 0 with zero tokens.
          expect(block.lineCount()).toBe(1);
          const line0 = block.getLine(0);
          expect(isOk(line0)).toBe(true);
          if (isOk(line0)) {
            expect(line0.value.index).toBe(0);
            expect(line0.value.tokens.length).toBe(0);
          }

          // Any token request on the empty line 0 errors.
          const tokenResult = block.getToken(0, tokenPos);
          expect(isErr(tokenResult)).toBe(true);
          if (isErr(tokenResult)) {
            expect(tokenResult.error.key).toBe("error.codeBlock.tokenOutOfRange");
          }

          // Any line index other than 0 errors.
          const lineResult = block.getLine(nonZeroLine);
          expect(isErr(lineResult)).toBe(true);
          if (isErr(lineResult)) {
            expect(lineResult.error.key).toBe("error.codeBlock.lineOutOfRange");
          }

          // Content is unchanged after the failed requests.
          expect(contentSnapshot(block)).toBe(before);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
