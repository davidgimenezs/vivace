"""Fade animations."""

from __future__ import annotations

from engine.core.animation import Animation, Easing
from engine.core.mobject import Mobject


class FadeIn(Animation):
    def __init__(self, mobject: Mobject, duration: float = 1.0, easing=Easing.ease_in_out) -> None:
        super().__init__(mobject, duration, easing)
        self._target_opacity = 1.0

    def begin(self) -> None:
        super().begin()
        self._target_opacity = 1.0
        self.mobject.opacity = 0.0
        # Propagate to any already-added children (e.g. composite mobjects).
        for m in self.mobject.walk():
            m.opacity = 0.0

    def interpolate(self, alpha: float) -> None:
        for m in self.mobject.walk():
            m.opacity = self._target_opacity * alpha


class FadeOut(Animation):
    def __init__(self, mobject: Mobject, duration: float = 1.0, easing=Easing.ease_in_out) -> None:
        super().__init__(mobject, duration, easing)
        self._start_opacity = 1.0

    def begin(self) -> None:
        super().begin()
        self._start_opacity = self.mobject.opacity

    def interpolate(self, alpha: float) -> None:
        for m in self.mobject.walk():
            m.opacity = self._start_opacity * (1 - alpha)
