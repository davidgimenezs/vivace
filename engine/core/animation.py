"""Animation system: time-parameterized transforms over mobjects."""

from __future__ import annotations

import math
from typing import Callable, TYPE_CHECKING

if TYPE_CHECKING:
    from engine.core.mobject import Mobject


EasingFn = Callable[[float], float]


class Easing:
    """Standard easing functions. Each takes t in [0, 1] and returns [0, 1]."""

    @staticmethod
    def linear(t: float) -> float:
        return t

    @staticmethod
    def ease_in(t: float) -> float:
        return t * t

    @staticmethod
    def ease_out(t: float) -> float:
        return 1 - (1 - t) ** 2

    @staticmethod
    def ease_in_out(t: float) -> float:
        if t < 0.5:
            return 2 * t * t
        return 1 - (-2 * t + 2) ** 2 / 2

    @staticmethod
    def ease_in_cubic(t: float) -> float:
        return t ** 3

    @staticmethod
    def ease_out_cubic(t: float) -> float:
        return 1 - (1 - t) ** 3

    @staticmethod
    def ease_in_out_cubic(t: float) -> float:
        if t < 0.5:
            return 4 * t ** 3
        return 1 - (-2 * t + 2) ** 3 / 2

    @staticmethod
    def bounce(t: float) -> float:
        n1, d1 = 7.5625, 2.75
        if t < 1 / d1:
            return n1 * t * t
        if t < 2 / d1:
            t -= 1.5 / d1
            return n1 * t * t + 0.75
        if t < 2.5 / d1:
            t -= 2.25 / d1
            return n1 * t * t + 0.9375
        t -= 2.625 / d1
        return n1 * t * t + 0.984375

    @staticmethod
    def spring(t: float) -> float:
        # Damped oscillation that settles at 1.0
        return 1 - math.exp(-6 * t) * math.cos(12 * t)


class Animation:
    """Base class for animations.

    An animation mutates one or more mobjects over a fixed duration.
    Subclasses implement `begin()`, `interpolate(alpha)`, and optionally `finish()`.
    """

    def __init__(
        self,
        mobject: "Mobject",
        duration: float = 1.0,
        easing: EasingFn = Easing.ease_in_out,
    ) -> None:
        if duration <= 0:
            raise ValueError("duration must be positive")
        self.mobject = mobject
        self.duration = duration
        self.easing = easing
        self._started = False

    def begin(self) -> None:
        """Called once before the first frame. Capture initial state here."""
        self._started = True

    def update(self, t: float) -> None:
        """Drive animation to time t in [0, duration]."""
        if not self._started:
            self.begin()
        alpha = max(0.0, min(1.0, t / self.duration))
        self.interpolate(self.easing(alpha))

    def interpolate(self, alpha: float) -> None:
        """Apply state for eased alpha in [0, 1]. Override in subclasses."""
        raise NotImplementedError

    def finish(self) -> None:
        """Called once after the last frame. Apply final state exactly."""
        self.interpolate(1.0)


class AnimationGroup(Animation):
    """Play multiple animations in parallel."""

    def __init__(
        self,
        *animations: Animation,
        lag_ratio: float = 0.0,
    ) -> None:
        if not animations:
            raise ValueError("AnimationGroup needs at least one animation")
        self.animations = list(animations)
        self.lag_ratio = lag_ratio
        # Duration accounts for staggered start times.
        if lag_ratio == 0.0:
            duration = max(a.duration for a in animations)
        else:
            starts = [i * lag_ratio * animations[0].duration for i in range(len(animations))]
            duration = max(s + a.duration for s, a in zip(starts, animations))
        # Use first mobject as nominal target; AnimationGroup drives its own children.
        super().__init__(animations[0].mobject, duration=duration, easing=Easing.linear)

    def begin(self) -> None:
        super().begin()
        for a in self.animations:
            a.begin()

    def update(self, t: float) -> None:
        if not self._started:
            self.begin()
        base = self.animations[0].duration
        for i, a in enumerate(self.animations):
            offset = i * self.lag_ratio * base
            local_t = t - offset
            if local_t < 0:
                continue
            a.update(min(local_t, a.duration))

    def interpolate(self, alpha: float) -> None:  # not used; update is overridden
        pass

    def finish(self) -> None:
        for a in self.animations:
            a.finish()
