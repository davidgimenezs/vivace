"""Tests for Camera coordinate conversion."""

from __future__ import annotations

import math

import numpy as np

from engine.core.camera import Camera
from engine.core.format import YOUTUBE_HD, YOUTUBE_SHORT


def test_origin_maps_to_frame_center() -> None:
    cam = Camera(YOUTUBE_HD)
    px = cam.logical_to_pixel(np.array([0.0, 0.0]))
    assert math.isclose(px[0], YOUTUBE_HD.width / 2)
    assert math.isclose(px[1], YOUTUBE_HD.height / 2)


def test_y_is_flipped() -> None:
    cam = Camera(YOUTUBE_HD)
    above = cam.logical_to_pixel(np.array([0.0, 1.0]))
    below = cam.logical_to_pixel(np.array([0.0, -1.0]))
    # +y in logical space should be *above* (smaller pixel y)
    assert above[1] < below[1]


def test_pixels_per_unit_matches_format() -> None:
    cam = Camera(YOUTUBE_HD)
    # 9 logical units tall → should span the full frame height.
    top = cam.logical_to_pixel(np.array([0.0, 4.5]))
    bottom = cam.logical_to_pixel(np.array([0.0, -4.5]))
    assert math.isclose(bottom[1] - top[1], YOUTUBE_HD.height, rel_tol=1e-6)


def test_vertical_format_preserves_logical_height() -> None:
    cam = Camera(YOUTUBE_SHORT)
    top = cam.logical_to_pixel(np.array([0.0, 4.5]))
    bottom = cam.logical_to_pixel(np.array([0.0, -4.5]))
    # 9 logical units should span the full 1920px vertical frame.
    assert math.isclose(bottom[1] - top[1], YOUTUBE_SHORT.height, rel_tol=1e-6)


def test_zoom_scales_lengths() -> None:
    cam = Camera(YOUTUBE_HD)
    base = cam.logical_length_to_pixels(1.0)
    cam.set_zoom(2.0)
    zoomed = cam.logical_length_to_pixels(1.0)
    assert math.isclose(zoomed, base * 2)
