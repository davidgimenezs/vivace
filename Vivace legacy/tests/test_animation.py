"""Tests for Animation interpolation and Scene timeline."""

from __future__ import annotations

import math

from engine.animations.fade import FadeIn, FadeOut
from engine.animations.transform import Move
from engine.core.animation import Easing
from engine.core.mobject import Mobject
from engine.core.scene import Scene


def test_easing_bounds() -> None:
    for fn in (Easing.linear, Easing.ease_in, Easing.ease_out, Easing.ease_in_out):
        assert math.isclose(fn(0.0), 0.0, abs_tol=1e-9)
        assert math.isclose(fn(1.0), 1.0, abs_tol=1e-9)


def test_fade_in_drives_opacity() -> None:
    m = Mobject()
    anim = FadeIn(m, duration=1.0, easing=Easing.linear)
    anim.begin()
    assert m.opacity == 0.0
    anim.interpolate(0.5)
    assert math.isclose(m.opacity, 0.5)
    anim.finish()
    assert m.opacity == 1.0


def test_fade_out_drives_opacity() -> None:
    m = Mobject()
    m.opacity = 1.0
    anim = FadeOut(m, duration=1.0, easing=Easing.linear)
    anim.begin()
    anim.interpolate(0.25)
    assert math.isclose(m.opacity, 0.75)
    anim.finish()
    assert m.opacity == 0.0


def test_move_interpolates_position() -> None:
    m = Mobject()
    m.move_to(0.0, 0.0)
    anim = Move(m, to=(4.0, 0.0), duration=1.0, easing=Easing.linear)
    anim.begin()
    anim.interpolate(0.5)
    assert math.isclose(m.position[0], 2.0)
    anim.finish()
    assert math.isclose(m.position[0], 4.0)


def test_scene_timeline_accumulates_duration() -> None:
    class S(Scene):
        def construct(self) -> None:
            m = Mobject()
            self.add(m)
            self.play(FadeIn(m, duration=1.0))
            self.wait(0.5)
            self.play(FadeOut(m, duration=2.0))

    scene = S()
    assert math.isclose(scene.total_duration, 3.5)


def test_scene_state_at_applies_animations() -> None:
    class S(Scene):
        def construct(self) -> None:
            self.target = Mobject()
            self.add(self.target)
            self.play(FadeIn(self.target, duration=1.0, easing=Easing.linear))

    scene = S()
    scene.build()
    scene.state_at(0.5)
    assert math.isclose(scene.target.opacity, 0.5)
    scene.state_at(1.0)
    assert math.isclose(scene.target.opacity, 1.0)
