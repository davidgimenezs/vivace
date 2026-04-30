"""Camera: converts between logical unit space and pixel space.

Logical space origin is at the center of the frame. +x goes right, +y goes up.
Pixel space origin is top-left, +y goes down (Skia convention).
"""

from __future__ import annotations

import numpy as np

from engine.core.format import Format


class Camera:
    """Maps logical coordinates to pixel coordinates for a given format.

    Supports zoom and pan for Camera animations (Section 10 of the design doc).
    """

    def __init__(self, format: Format) -> None:
        self.format = format
        self.center: np.ndarray = np.array([0.0, 0.0])
        self.zoom: float = 1.0

    def logical_to_pixel(self, point: np.ndarray) -> np.ndarray:
        """Convert a logical-space point to pixel space."""
        ppu = self.format.pixels_per_unit * self.zoom
        # Shift by camera center, then scale, then center on frame.
        x = (point[0] - self.center[0]) * ppu + self.format.width / 2
        # Flip Y so +y is up in logical space.
        y = -(point[1] - self.center[1]) * ppu + self.format.height / 2
        return np.array([x, y])

    def logical_length_to_pixels(self, length: float) -> float:
        return length * self.format.pixels_per_unit * self.zoom

    def pan_to(self, x: float, y: float) -> None:
        self.center = np.array([x, y])

    def set_zoom(self, zoom: float) -> None:
        if zoom <= 0:
            raise ValueError("zoom must be positive")
        self.zoom = zoom
