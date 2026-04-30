"""Arrow primitive: a line with a triangular head."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

import numpy as np

from engine.core.mobject import Mobject

if TYPE_CHECKING:
    import skia

    from engine.core.camera import Camera


class Arrow(Mobject):
    """Arrow from `start` to `end` in logical space."""

    def __init__(
        self,
        start: tuple[float, float],
        end: tuple[float, float],
        *,
        color: tuple[int, int, int] = (235, 235, 235),
        stroke_width: float = 0.05,
        head_size: float = 0.25,
    ) -> None:
        super().__init__()
        self.start = np.array(start, dtype=float)
        self.end = np.array(end, dtype=float)
        self.color = color
        self.stroke_width = stroke_width
        self.head_size = head_size

    def set_endpoints(self, start: tuple[float, float], end: tuple[float, float]) -> None:
        self.start = np.array(start, dtype=float)
        self.end = np.array(end, dtype=float)

    def _draw_self(self, canvas: "skia.Canvas", camera: "Camera") -> None:
        import skia

        r, g, b = self.color
        alpha = int(round(self.opacity * 255))
        stroke_px = camera.logical_length_to_pixels(self.stroke_width)

        line_paint = skia.Paint(
            Color=skia.Color(r, g, b, alpha),
            AntiAlias=True,
            Style=skia.Paint.kStroke_Style,
            StrokeWidth=stroke_px,
            StrokeCap=skia.Paint.kRound_Cap,
        )
        fill_paint = skia.Paint(
            Color=skia.Color(r, g, b, alpha),
            AntiAlias=True,
            Style=skia.Paint.kFill_Style,
        )

        # Shorten the line so it doesn't poke through the arrowhead.
        direction = self.end - self.start
        length = float(np.linalg.norm(direction))
        if length == 0:
            return
        unit = direction / length
        tip = self.end
        base = self.end - unit * self.head_size

        p_start = camera.logical_to_pixel(self.start)
        p_base = camera.logical_to_pixel(base)
        canvas.drawLine(p_start[0], p_start[1], p_base[0], p_base[1], line_paint)

        # Arrowhead triangle
        perp = np.array([-unit[1], unit[0]])
        half_w = self.head_size * 0.4
        left = base + perp * half_w
        right = base - perp * half_w

        path = skia.Path()
        pt_tip = camera.logical_to_pixel(tip)
        pt_left = camera.logical_to_pixel(left)
        pt_right = camera.logical_to_pixel(right)
        path.moveTo(pt_tip[0], pt_tip[1])
        path.lineTo(pt_left[0], pt_left[1])
        path.lineTo(pt_right[0], pt_right[1])
        path.close()
        canvas.drawPath(path, fill_paint)
