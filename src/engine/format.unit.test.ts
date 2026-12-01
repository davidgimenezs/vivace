// Unit tests for the named output-format presets and the default format
// (task 3.4).
//
// Asserts the three built-in formats have exact pixel dimensions and frame
// rates, and that `youtube_hd` is the default active format. See design.md
// "Output Format Model" (Requirements 5.1, 5.6).

import { describe, it, expect } from "vitest";
import type { OutputFormat } from "@core/index";
import { BUILTIN_FORMATS, DEFAULT_FORMAT_ID } from "./format";

/** Look up a built-in format by id, failing the test if it is absent. */
function formatById(id: string): OutputFormat {
  const fmt = BUILTIN_FORMATS.find((f) => f.id === id);
  expect(fmt, `expected a built-in format with id "${id}"`).toBeDefined();
  return fmt as OutputFormat;
}

describe("Built-in output formats (Req 5.1)", () => {
  it("provides exactly the three named presets", () => {
    expect(BUILTIN_FORMATS.map((f) => f.id)).toEqual([
      "youtube_hd",
      "vertical_hd",
      "square_hd",
    ]);
  });

  it("defines youtube_hd as 1920x1080 @ 60fps (16:9 landscape)", () => {
    expect(formatById("youtube_hd")).toEqual({
      id: "youtube_hd",
      width: 1920,
      height: 1080,
      fps: 60,
    });
  });

  it("defines vertical_hd as 1080x1920 @ 30fps (9:16 vertical)", () => {
    expect(formatById("vertical_hd")).toEqual({
      id: "vertical_hd",
      width: 1080,
      height: 1920,
      fps: 30,
    });
  });

  it("defines square_hd as 1080x1080 @ 30fps (1:1 square)", () => {
    expect(formatById("square_hd")).toEqual({
      id: "square_hd",
      width: 1080,
      height: 1080,
      fps: 30,
    });
  });
});

describe("Default active output format (Req 5.6)", () => {
  it("designates youtube_hd as the default", () => {
    expect(DEFAULT_FORMAT_ID).toBe("youtube_hd");
  });

  it("resolves the default id to a defined built-in format", () => {
    expect(BUILTIN_FORMATS.some((f) => f.id === DEFAULT_FORMAT_ID)).toBe(true);
  });
});
