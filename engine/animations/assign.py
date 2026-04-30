"""Semantic animation: Assign(variable, value)."""

from __future__ import annotations

from typing import Any

from engine.core.animation import Animation, Easing
from engine.semantic.variable import Variable


class Assign(Animation):
    """Animate a value being assigned to a Variable.

    Effect: the box pulses (brief scale-up) and the displayed value updates
    at the midpoint of the animation.
    """

    def __init__(
        self,
        variable: Variable,
        value: Any,
        duration: float = 0.8,
    ) -> None:
        super().__init__(variable, duration, easing=Easing.ease_in_out)
        self.variable = variable
        self.new_value = value
        self._swapped = False
        self._base_scale: float = 1.0

    def begin(self) -> None:
        super().begin()
        self._swapped = False
        self._base_scale = self.variable.box.scale

    def interpolate(self, alpha: float) -> None:
        # Scale pulse: peaks at 1.15x at alpha=0.5.
        pulse = 1.0 + 0.15 * (1 - abs(alpha * 2 - 1))
        self.variable.box.scale = self._base_scale * pulse
        self.variable.value_text.scale = pulse
        if alpha >= 0.5 and not self._swapped:
            self.variable.value = self.new_value
            self._swapped = True

    def finish(self) -> None:
        super().finish()
        self.variable.box.scale = self._base_scale
        self.variable.value_text.scale = 1.0
        self.variable.value = self.new_value
