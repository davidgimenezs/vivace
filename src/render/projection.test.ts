import { describe, it, expect } from "vitest";
import { LOGICAL_HEIGHT, type CameraState, type OutputFormat } from "@core/index";
import { logicalWidth, pixelsPerUnit, logicalToPixel } from "@render/projection";

const youtubeHd: OutputFormat = { id: "youtube_hd", width: 1920, height: 1080, fps: 60 };
const verticalHd: OutputFormat = { id: "vertical_hd", width: 1080, height: 1920, fps: 30 };
const squareHd: OutputFormat = { id: "square_hd", width: 1080, height: 1080, fps: 30 };

const defaultCamera: CameraState = { zoom: 1.0, center: { x: 0, y: 0 } };

describe("logicalWidth", () => {
  it("derives 16 logical units for a 16:9 format (Req 4.2)", () => {
    expect(logicalWidth(youtubeHd)).toBeCloseTo(16);
  });

  it("derives logical width from the aspect ratio for a 9:16 format", () => {
    expect(logicalWidth(verticalHd)).toBeCloseTo(LOGICAL_HEIGHT * (1080 / 1920));
  });

  it("equals the logical height for a 1:1 format", () => {
    expect(logicalWidth(squareHd)).toBeCloseTo(LOGICAL_HEIGHT);
  });
});

describe("pixelsPerUnit", () => {
  it("is height / LOGICAL_HEIGHT at zoom 1.0 (Req 4.3)", () => {
    expect(pixelsPerUnit(youtubeHd)).toBeCloseTo(1080 / 9);
    expect(pixelsPerUnit(verticalHd)).toBeCloseTo(1920 / 9);
  });
});

describe("logicalToPixel", () => {
  it("maps the logical origin to the frame center at the default camera (Req 4.5)", () => {
    const px = logicalToPixel({ x: 0, y: 0 }, youtubeHd, defaultCamera);
    expect(px.x).toBeCloseTo(youtubeHd.width / 2);
    expect(px.y).toBeCloseTo(youtubeHd.height / 2);
  });

  it("applies the uniform scale height/9 equally to both axes and flips +y (Req 4.3, 4.1)", () => {
    const ppu = 1080 / 9;
    const px = logicalToPixel({ x: 2, y: 3 }, youtubeHd, defaultCamera);
    expect(px.x).toBeCloseTo(2 * ppu + 1920 / 2);
    expect(px.y).toBeCloseTo(-3 * ppu + 1080 / 2);
  });

  it("flips the y axis so +y logical moves up (smaller pixel-y)", () => {
    const up = logicalToPixel({ x: 0, y: 1 }, youtubeHd, defaultCamera);
    const down = logicalToPixel({ x: 0, y: -1 }, youtubeHd, defaultCamera);
    expect(up.y).toBeLessThan(youtubeHd.height / 2);
    expect(down.y).toBeGreaterThan(youtubeHd.height / 2);
  });

  it("applies camera zoom to the per-unit scale (Req 10.2)", () => {
    const cam: CameraState = { zoom: 2.0, center: { x: 0, y: 0 } };
    const ppu = (1080 / 9) * 2.0;
    const px = logicalToPixel({ x: 1, y: 0 }, youtubeHd, cam);
    expect(px.x).toBeCloseTo(1 * ppu + 1920 / 2);
  });

  it("applies camera center offset so the centered point lands at the frame center (Req 10.3)", () => {
    const cam: CameraState = { zoom: 1.0, center: { x: 4, y: -2 } };
    const px = logicalToPixel({ x: 4, y: -2 }, youtubeHd, cam);
    expect(px.x).toBeCloseTo(youtubeHd.width / 2);
    expect(px.y).toBeCloseTo(youtubeHd.height / 2);
  });
});
