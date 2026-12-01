"""Animation engine: a code-aware framework for educational programming videos."""

from engine.core.format import (
    Format,
    YOUTUBE_HD,
    YOUTUBE_4K,
    YOUTUBE_SHORT,
    INSTAGRAM_REEL,
    TIKTOK,
    SQUARE,
    FORMATS,
)
from engine.core.scene import Scene
from engine.core.mobject import Mobject
from engine.core.animation import Animation, Easing

__version__ = "0.1.0"

__all__ = [
    "Format",
    "YOUTUBE_HD",
    "YOUTUBE_4K",
    "YOUTUBE_SHORT",
    "INSTAGRAM_REEL",
    "TIKTOK",
    "SQUARE",
    "FORMATS",
    "Scene",
    "Mobject",
    "Animation",
    "Easing",
]
