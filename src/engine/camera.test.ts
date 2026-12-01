// Unit tests for the Camera (task 12.3).
//
// Verifies the camera's initialization defaults: a freshly constructed Camera
// starts at zoom 1.0 and centered on the logical-space origin, so the full
// logical-unit space of the active output format is visible.
// See design.md "Camera". (Requirement 10.4)

import { describe, it, expect } from "vitest";
import { Camera } from "./camera";

describe("Camera initialization defaults", () => {
  // Validates: Requirement 10.4
  it("initializes with a zoom factor of 1.0", () => {
    const camera = new Camera();

    expect(camera.snapshot().zoom).toBe(1.0);
  });

  // Validates: Requirement 10.4
  it("initializes centered on the logical-space origin", () => {
    const camera = new Camera();

    expect(camera.snapshot().center).toEqual({ x: 0, y: 0 });
  });
});
