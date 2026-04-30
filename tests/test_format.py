"""Tests for the format/coordinate system (no rendering required)."""

from __future__ import annotations

import math

import pytest

from engine.core.format import (
    FORMATS,
    INSTAGRAM_REEL,
    LOGICAL_HEIGHT,
    SQUARE,
    YOUTUBE_HD,
    YOUTUBE_SHORT,
    Format,
    get_format,
)


def test_format_aspect_and_orientation() -> None:
    assert math.isclose(YOUTUBE_HD.aspect_ratio, 16 / 9, rel_tol=1e-6)
    assert not YOUTUBE_HD.is_vertical
    assert YOUTUBE_SHORT.is_vertical
    assert INSTAGRAM_REEL.is_vertical
    assert SQUARE.is_square


def test_logical_height_is_constant() -> None:
    for fmt in FORMATS.values():
        assert fmt.logical_height == LOGICAL_HEIGHT


def test_logical_width_follows_aspect_ratio() -> None:
    assert math.isclose(YOUTUBE_HD.logical_width, 16.0, rel_tol=1e-6)
    assert math.isclose(YOUTUBE_SHORT.logical_width, 9.0 * (1080 / 1920), rel_tol=1e-6)
    assert math.isclose(SQUARE.logical_width, 9.0, rel_tol=1e-6)


def test_pixels_per_unit() -> None:
    assert YOUTUBE_HD.pixels_per_unit == 1080 / LOGICAL_HEIGHT


def test_get_format_lookup() -> None:
    assert get_format("youtube_hd") is YOUTUBE_HD
    with pytest.raises(ValueError):
        get_format("not_a_format")


def test_custom_format() -> None:
    f = Format("custom", 800, 600, 24)
    assert math.isclose(f.aspect_ratio, 4 / 3, rel_tol=1e-6)
    assert f.logical_height == LOGICAL_HEIGHT
    assert math.isclose(f.logical_width, LOGICAL_HEIGHT * 4 / 3, rel_tol=1e-6)
