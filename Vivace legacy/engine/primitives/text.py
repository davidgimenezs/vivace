"""Text primitive backed by Skia."""

from __future__ import annotations

from typing import TYPE_CHECKING

from engine.core.mobject import Mobject

if TYPE_CHECKING:
    import skia

    from engine.core.camera import Camera


DEFAULT_FONT = "DejaVu Sans"
DEFAULT_MONO_FONT = "DejaVu Sans Mono"


class Text(Mobject):
    """A run of text positioned by its center in logical space.

    `size` is the font size in *logical units*; the renderer scales it to
    pixels based on the active format.
    """

    def __init__(
        self,
        text: str,
        *,
        size: float = 0.5,
        color: tuple[int, int, int] = (235, 235, 235),
        font_family: str = DEFAULT_FONT,
        bold: bool = False,
        italic: bool = False,
    ) -> None:
        super().__init__()
        self.text = text
        self.size = size
        self.color = color
        self.font_family = font_family
        self.bold = bold
        self.italic = italic

    def _draw_self(self, canvas: "skia.Canvas", camera: "Camera") -> None:
        import skia

        font_size_px = camera.logical_length_to_pixels(self.size) * self.scale
        style = skia.FontStyle(
            weight=skia.FontStyle.kBold_Weight if self.bold else skia.FontStyle.kNormal_Weight,
            width=skia.FontStyle.kNormal_Width,
            slant=(
                skia.FontStyle.kItalic_Slant if self.italic else skia.FontStyle.kUpright_Slant
            ),
        )
        typeface = skia.Typeface(self.font_family, style)
        font = skia.Font(typeface, font_size_px)

        r, g, b = self.color
        alpha = int(round(self.opacity * 255))
        paint = skia.Paint(Color=skia.Color(r, g, b, alpha), AntiAlias=True)

        # Measure to center the text around self.position.
        width = font.measureText(self.text)
        metrics = font.getMetrics()
        ascent = -metrics.fAscent
        descent = metrics.fDescent

        px, py = camera.logical_to_pixel(self.position)
        draw_x = px - width / 2
        draw_y = py + (ascent - descent) / 2

        canvas.drawString(self.text, draw_x, draw_y, font, paint)
