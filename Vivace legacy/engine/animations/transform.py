"""Basic transform animations: Move, Scale, Rotate."""

from __future__ import annotations

import numpy as np

from engine.core.animation import Animation, Easing
from engine.core.mobject import Mobject


class Move(Animation):
    """Translate a mobject to a target position."""

    def __init__(
        self,
        mobject: Mobject,
        to: tuple[float, float],
        duration: float = 1.0,
        easing=Easing.ease_in_out,
    ) -> None:
        super().__init__(mobject, duration, easing)
        self._target = np.array(to, dtype=float)
        self._start: np.ndarray | None = None

    def begin(self) -> None:
        super().begin()
        self._start = self.mobject.position.copy()

    def interpolate(self, alpha: float) -> None:
        assert self._start is not None
        new_pos = self._start + (self._target - self._start) * alpha
        # Use the mobject's own move_to if it overrides layout (e.g. Variable).
        self.mobject.move_to(float(new_pos[0]), float(new_pos[1]))


class Scale(Animation):
    def __init__(
        self,
        mobject: Mobject,
        factor: float,
        duration: float = 1.0,
        easing=Easing.ease_in_out,
    ) -> None:
        super().__init__(mobject, duration, easing)
        self._factor = factor
        self._start_scale: float | None = None

    def begin(self) -> None:
        super().begin()
        self._start_scale = self.mobject.scale

    def interpolate(self, alpha: float) -> None:
        assert self._start_scale is not None
        target = self._start_scale * self._factor
        self.mobject.scale = self._start_scale + (target - self._start_scale) * alpha


class Rotate(Animation):
    def __init__(
        self,
        mobject: Mobject,
        angle: float,
        duration: float = 1.0,
        easing=Easing.ease_in_out,
    ) -> None:
        super().__init__(mobject, duration, easing)
        self._angle = angle
        self._start_rotation: float | None = None

    def begin(self) -> None:
        super().begin()
        self._start_rotation = self.mobject.rotation

    def interpolate(self, alpha: float) -> None:
        assert self._start_rotation is not None
        self.mobject.rotation = self._start_rotation + self._angle * alpha
