"""Basic geometric shapes."""

from __future__ import annotations

from typing import TYPE_CHECKING

from engine.core.mobject import Mobject

if TYPE_CHECKING:
    import skia

    from engine.core.camera import Camera


Color = tuple[int, int, int]


class Rectangle(Mobject):
    """Axis-aligned rectangle centered on self.position."""

    def __init__(
        self,
        width: float = 2.0,
        height: float = 1.0,
        *,
        fill_color: Color | None = None,
        stroke_color: Color | None = (235, 235, 235),
        stroke_width: float = 0.04,
    ) -> None:
        super().__init__()
        self.width = width
        self.height = height
        self.fill_color = fill_color
        self.stroke_color = stroke_color
        self.stroke_width = stroke_width

    def _draw_self(self, canvas: "skia.Canvas", camera: "Camera") -> None:
        import skia

        cx, cy = camera.logical_to_pixel(self.position)
        w = camera.logical_length_to_pixels(self.width) * self.scale
        h = camera.logical_length_to_pixels(self.height) * self.scale
        rect = skia.Rect.MakeXYWH(cx - w / 2, cy - h / 2, w, h)
        _paint_rect(canvas, rect, self.fill_color, self.stroke_color, self.stroke_width, self.opacity, camera)


class RoundedRectangle(Rectangle):
    def __init__(self, *args, corner_radius: float = 0.1, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.corner_radius = corner_radius

    def _draw_self(self, canvas: "skia.Canvas", camera: "Camera") -> None:
        import skia

        cx, cy = camera.logical_to_pixel(self.position)
        w = camera.logical_length_to_pixels(self.width) * self.scale
        h = camera.logical_length_to_pixels(self.height) * self.scale
        r = camera.logical_length_to_pixels(self.corner_radius)
        rect = skia.Rect.MakeXYWH(cx - w / 2, cy - h / 2, w, h)
        rrect = skia.RRect.MakeRectXY(rect, r, r)

        if self.fill_color is not None:
            paint = _fill_paint(self.fill_color, self.opacity)
            canvas.drawRRect(rrect, paint)
        if self.stroke_color is not None and self.stroke_width > 0:
            paint = _stroke_paint(
                self.stroke_color,
                camera.logical_length_to_pixels(self.stroke_width),
                self.opacity,
            )
            canvas.drawRRect(rrect, paint)


class Circle(Mobject):
    def __init__(
        self,
        radius: float = 0.5,
        *,
        fill_color: Color | None = None,
        stroke_color: Color | None = (235, 235, 235),
        stroke_width: float = 0.04,
    ) -> None:
        super().__init__()
        self.radius = radius
        self.fill_color = fill_color
        self.stroke_color = stroke_color
        self.stroke_width = stroke_width

    def _draw_self(self, canvas: "skia.Canvas", camera: "Camera") -> None:
        cx, cy = camera.logical_to_pixel(self.position)
        r = camera.logical_length_to_pixels(self.radius) * self.scale

        if self.fill_color is not None:
            paint = _fill_paint(self.fill_color, self.opacity)
            canvas.drawCircle(cx, cy, r, paint)
        if self.stroke_color is not None and self.stroke_width > 0:
            paint = _stroke_paint(
                self.stroke_color,
                camera.logical_length_to_pixels(self.stroke_width),
                self.opacity,
            )
            canvas.drawCircle(cx, cy, r, paint)


# --- helpers ---------------------------------------------------------------


def _fill_paint(color: Color, opacity: float):
    import skia

    r, g, b = color
    alpha = int(round(opacity * 255))
    return skia.Paint(
        Color=skia.Color(r, g, b, alpha),
        AntiAlias=True,
        Style=skia.Paint.kFill_Style,
    )


def _stroke_paint(color: Color, width_px: float, opacity: float):
    import skia

    r, g, b = color
    alpha = int(round(opacity * 255))
    return skia.Paint(
        Color=skia.Color(r, g, b, alpha),
        AntiAlias=True,
        Style=skia.Paint.kStroke_Style,
        StrokeWidth=width_px,
    )


def _paint_rect(canvas, rect, fill_color, stroke_color, stroke_width, opacity, camera) -> None:
    if fill_color is not None:
        canvas.drawRect(rect, _fill_paint(fill_color, opacity))
    if stroke_color is not None and stroke_width > 0:
        canvas.drawRect(
            rect,
            _stroke_paint(stroke_color, camera.logical_length_to_pixels(stroke_width), opacity),
        )
