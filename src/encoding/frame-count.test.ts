import { describe, it, expect } from "vitest";
import { frameCount } from "@encoding/frame-count";

describe("frameCount", () => {
  it("computes round(duration × fps) for a whole-frame case (Req 11.3)", () => {
    expect(frameCount(2, 60)).toBe(120);
    expect(frameCount(10, 30)).toBe(300);
  });

  it("rounds to the nearest whole frame (Req 11.3)", () => {
    // 1.5 frames -> rounds up to 2
    expect(frameCount(0.05, 30)).toBe(2);
    // 1.4 frames -> rounds down to 1
    expect(frameCount(0.04, 30)).toBe(1);
  });

  it("returns 0 for a zero-duration scene", () => {
    expect(frameCount(0, 60)).toBe(0);
  });
});
