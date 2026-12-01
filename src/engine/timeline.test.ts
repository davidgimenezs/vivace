// Unit tests for Timeline scheduling and duration (task 10.1).
//
// Covers cursor initialization (Req 8.2), play scheduling + cursor advancement
// (Req 8.1, 8.3), wait advancing the cursor without an entry (Req 8.4), total
// duration as the latest end time or 0 when empty (Req 8.5), and rejection of
// negative durations leaving entries and cursor unchanged (Req 8.8).

import { describe, expect, it } from "vitest";
import type { AnimationSpec } from "@animation/index";
import { isErr, isOk } from "@core/index";
import { Timeline } from "./timeline";

const fadeIn = (targetId = "a"): AnimationSpec => ({
  kind: "fadeIn",
  targetId,
  easing: "linear",
});

describe("Timeline initialization (Req 8.2)", () => {
  it("starts with an empty schedule and a cursor at 0", () => {
    const timeline = new Timeline();
    expect(timeline.entries).toEqual([]);
    expect(timeline.cursor).toBe(0);
  });

  it("reports a total duration of 0 when empty (Req 8.5)", () => {
    expect(new Timeline().totalDuration()).toBe(0);
  });
});

describe("Timeline.play scheduling (Req 8.1, 8.3)", () => {
  it("appends an entry at startTime = cursor and advances the cursor", () => {
    const timeline = new Timeline();
    const result = timeline.play(fadeIn(), 2);
    expect(isOk(result)).toBe(true);
    expect(timeline.entries).toHaveLength(1);
    expect(timeline.entries[0].startTime).toBe(0);
    expect(timeline.entries[0].duration).toBe(2);
    expect(timeline.cursor).toBe(2);
  });

  it("anchors successive plays back-to-back at the moving cursor", () => {
    const timeline = new Timeline();
    timeline.play(fadeIn("a"), 2);
    timeline.play(fadeIn("b"), 3);
    expect(timeline.entries.map((e) => e.startTime)).toEqual([0, 2]);
    expect(timeline.entries.map((e) => e.duration)).toEqual([2, 3]);
    expect(timeline.cursor).toBe(5);
  });

  it("carries the self-contained spec and a unique id on each entry", () => {
    const timeline = new Timeline();
    const spec = fadeIn("target-1");
    timeline.play(spec, 1);
    timeline.play(fadeIn("target-2"), 1);
    expect(timeline.entries[0].spec).toBe(spec);
    expect(timeline.entries[0].id).not.toBe(timeline.entries[1].id);
  });

  it("allows a zero-duration play (degenerate but non-negative)", () => {
    const timeline = new Timeline();
    expect(isOk(timeline.play(fadeIn(), 0))).toBe(true);
    expect(timeline.entries).toHaveLength(1);
    expect(timeline.cursor).toBe(0);
  });
});

describe("Timeline.wait (Req 8.4)", () => {
  it("advances the cursor without adding an entry", () => {
    const timeline = new Timeline();
    const result = timeline.wait(4);
    expect(isOk(result)).toBe(true);
    expect(timeline.entries).toHaveLength(0);
    expect(timeline.cursor).toBe(4);
  });

  it("creates a gap before the next played entry", () => {
    const timeline = new Timeline();
    timeline.play(fadeIn("a"), 1);
    timeline.wait(2);
    timeline.play(fadeIn("b"), 1);
    expect(timeline.entries.map((e) => e.startTime)).toEqual([0, 3]);
    expect(timeline.cursor).toBe(4);
  });
});

describe("Timeline.totalDuration (Req 8.5)", () => {
  it("is the end time of the latest-ending entry", () => {
    const timeline = new Timeline();
    timeline.play(fadeIn("a"), 2);
    timeline.wait(1);
    timeline.play(fadeIn("b"), 3);
    // entries end at 2 and at 3+3 = 6.
    expect(timeline.totalDuration()).toBe(6);
  });

  it("ignores the trailing cursor position from a final wait", () => {
    const timeline = new Timeline();
    timeline.play(fadeIn("a"), 2);
    timeline.wait(10);
    // latest entry still ends at 2 even though the cursor is at 12.
    expect(timeline.cursor).toBe(12);
    expect(timeline.totalDuration()).toBe(2);
  });
});

describe("Timeline negative-duration rejection (Req 8.8)", () => {
  it("rejects a negative play duration, leaving entries and cursor unchanged", () => {
    const timeline = new Timeline();
    timeline.play(fadeIn("a"), 2); // cursor -> 2
    const result = timeline.play(fadeIn("b"), -1);
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.timeline.invalidDuration");
      expect(result.error.params?.duration).toBe("-1");
    }
    expect(timeline.entries).toHaveLength(1);
    expect(timeline.cursor).toBe(2);
  });

  it("rejects a negative wait, leaving the cursor unchanged", () => {
    const timeline = new Timeline();
    timeline.play(fadeIn("a"), 2); // cursor -> 2
    const result = timeline.wait(-5);
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.timeline.invalidDuration");
      expect(result.error.params?.duration).toBe("-5");
    }
    expect(timeline.entries).toHaveLength(1);
    expect(timeline.cursor).toBe(2);
  });
});

describe("SceneEngine timeline delegation (Req 8.1-8.5, 8.8)", () => {
  it("delegates play/wait/totalDuration to the scene timeline", async () => {
    const { SceneEngine } = await import("./scene-engine");
    const engine = new SceneEngine();
    expect(engine.totalDuration()).toBe(0);
    expect(isOk(engine.play(fadeIn("a"), 2))).toBe(true);
    expect(isOk(engine.wait(1))).toBe(true);
    expect(isOk(engine.play(fadeIn("b"), 3))).toBe(true);
    expect(engine.getScene().timeline.cursor).toBe(6);
    expect(engine.totalDuration()).toBe(6);
  });

  it("propagates negative-duration rejection without mutating the timeline", async () => {
    const { SceneEngine } = await import("./scene-engine");
    const engine = new SceneEngine();
    engine.play(fadeIn("a"), 2);
    const result = engine.play(fadeIn("b"), -3);
    expect(isErr(result)).toBe(true);
    expect(engine.getScene().timeline.entries).toHaveLength(1);
    expect(engine.getScene().timeline.cursor).toBe(2);
    expect(isErr(engine.wait(-1))).toBe(true);
    expect(engine.getScene().timeline.cursor).toBe(2);
  });
});
