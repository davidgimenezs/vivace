"""Output format definitions.

The engine works in a *logical unit space* with a fixed height of 9 units.
Logical width scales with the target aspect ratio, so scenes are portable
across 16:9, 9:16, and 1:1 formats.
"""

from __future__ import annotations

from dataclasses import dataclass


LOGICAL_HEIGHT: float = 9.0
"""Logical-space height in units. Fixed across all formats."""


@dataclass(frozen=True)
class Format:
    """A rendering target: resolution + framerate + identifier."""

    name: str
    width: int
    height: int
    fps: int

    @property
    def aspect_ratio(self) -> float:
        return self.width / self.height

    @property
    def is_vertical(self) -> bool:
        return self.height > self.width

    @property
    def is_square(self) -> bool:
        return self.width == self.height

    @property
    def logical_width(self) -> float:
        """Logical width in units (logical height is always LOGICAL_HEIGHT)."""
        return LOGICAL_HEIGHT * self.aspect_ratio

    @property
    def logical_height(self) -> float:
        return LOGICAL_HEIGHT

    @property
    def pixels_per_unit(self) -> float:
        return self.height / LOGICAL_HEIGHT


# Built-in format presets
YOUTUBE_HD = Format("youtube_hd", 1920, 1080, 60)
YOUTUBE_4K = Format("youtube_4k", 3840, 2160, 60)
YOUTUBE_SHORT = Format("youtube_short", 1080, 1920, 60)
INSTAGRAM_REEL = Format("instagram_reel", 1080, 1920, 30)
TIKTOK = Format("tiktok", 1080, 1920, 30)
SQUARE = Format("square", 1080, 1080, 30)


FORMATS: dict[str, Format] = {
    f.name: f
    for f in (YOUTUBE_HD, YOUTUBE_4K, YOUTUBE_SHORT, INSTAGRAM_REEL, TIKTOK, SQUARE)
}


def get_format(name: str) -> Format:
    """Look up a built-in format by name."""
    try:
        return FORMATS[name]
    except KeyError:
        available = ", ".join(FORMATS)
        raise ValueError(f"Unknown format {name!r}. Available: {available}") from None
