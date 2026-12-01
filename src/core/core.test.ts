import { describe, it, expect } from "vitest";
import {
  LOGICAL_HEIGHT,
  ok,
  err,
  isOk,
  isErr,
  localizedError,
  type Result,
  type LocalizedError,
  type Vec2,
  type RGBA,
  type Stroke,
  type PrimitiveState,
  type OutputFormat,
  type CameraState,
} from "@core/index";

describe("core value types", () => {
  it("exposes LOGICAL_HEIGHT as the fixed logical height of 9 units", () => {
    expect(LOGICAL_HEIGHT).toBe(9.0);
  });

  it("constructs each value type with the documented shape", () => {
    const position: Vec2 = { x: 1.5, y: -2.0 };
    const color: RGBA = { r: 255, g: 128, b: 0, a: 0.5 };
    const stroke: Stroke = { color, widthUnits: 0.1 };
    const state: PrimitiveState = {
      position,
      opacity: 1.0,
      scale: 1.0,
      rotation: 0.0,
    };
    const format: OutputFormat = {
      id: "youtube_hd",
      width: 1920,
      height: 1080,
      fps: 60,
    };
    const camera: CameraState = { zoom: 1.0, center: { x: 0, y: 0 } };

    expect(position).toEqual({ x: 1.5, y: -2.0 });
    expect(color.a).toBe(0.5);
    expect(stroke.widthUnits).toBe(0.1);
    expect(state.position).toBe(position);
    expect(format.id).toBe("youtube_hd");
    expect(camera.center).toEqual({ x: 0, y: 0 });
  });
});

describe("Result / error model", () => {
  it("ok() builds a success result carrying the value", () => {
    const result = ok(42);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(42);
  });

  it("err() builds a failure result carrying the error", () => {
    const error: LocalizedError = { key: "error.boom" };
    const result = err(error);
    expect(result.ok).toBe(false);
    expect(result.error).toBe(error);
  });

  it("isOk / isErr narrow the result branch", () => {
    const success: Result<number, LocalizedError> = ok(7);
    const failure: Result<number, LocalizedError> = err({ key: "error.x" });

    expect(isOk(success)).toBe(true);
    expect(isErr(success)).toBe(false);
    expect(isOk(failure)).toBe(false);
    expect(isErr(failure)).toBe(true);

    if (isOk(success)) {
      // value is accessible after narrowing
      expect(success.value).toBe(7);
    }
    if (isErr(failure)) {
      expect(failure.error.key).toBe("error.x");
    }
  });

  it("localizedError() omits params when none are supplied", () => {
    const error = localizedError("error.outOfRange");
    expect(error).toEqual({ key: "error.outOfRange" });
    expect("params" in error).toBe(false);
  });

  it("localizedError() carries interpolation params when supplied", () => {
    const error = localizedError("error.invalidAttribute", {
      attribute: "opacity",
    });
    expect(error.key).toBe("error.invalidAttribute");
    expect(error.params).toEqual({ attribute: "opacity" });
  });
});
