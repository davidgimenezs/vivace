"""Scene: authoring surface. Users subclass Scene and override construct()."""

from __future__ import annotations

from typing import TYPE_CHECKING

from engine.core.animation import Animation, AnimationGroup
from engine.core.camera import Camera
from engine.core.format import Format, YOUTUBE_HD
from engine.core.mobject import Mobject

if TYPE_CHECKING:
    import skia


class Scene:
    """Base scene. Override `construct()` to define the animation.

    Usage:
        class MyScene(Scene):
            def construct(self):
                text = Text("hello")
                self.add(text)
                self.play(FadeIn(text))
                self.wait(1.0)
    """

    # Default format; overridable per-subclass or via Renderer.
    format: Format = YOUTUBE_HD
    background_color: tuple[int, int, int] = (16, 18, 22)  # near-black

    def __init__(self, format: Format | None = None) -> None:
        if format is not None:
            self.format = format
        self.camera = Camera(self.format)
        self.root = Mobject()  # scene-root group; all mobjects are children
        # Timeline: each entry is (start_time, Animation). Computed during construct.
        self._timeline: list[tuple[float, Animation]] = []
        self._now: float = 0.0
        self._constructed: bool = False

    # --- authoring API -----------------------------------------------------

    def add(self, *mobjects: Mobject) -> None:
        """Add mobjects to the scene so they are rendered."""
        self.root.add(*mobjects)

    def remove(self, *mobjects: Mobject) -> None:
        self.root.remove(*mobjects)

    def play(self, *animations: Animation, lag_ratio: float = 0.0) -> None:
        """Schedule animations to play starting at current time."""
        if not animations:
            raise ValueError("play() requires at least one animation")
        if len(animations) == 1 and lag_ratio == 0.0:
            anim = animations[0]
        else:
            anim = AnimationGroup(*animations, lag_ratio=lag_ratio)
        self._timeline.append((self._now, anim))
        self._now += anim.duration

    def wait(self, duration: float = 1.0) -> None:
        """Advance the clock without animation."""
        if duration < 0:
            raise ValueError("wait duration must be non-negative")
        self._now += duration

    def construct(self) -> None:
        """Override this method to build the scene."""
        raise NotImplementedError

    # --- renderer hooks ----------------------------------------------------

    def build(self) -> None:
        """Run construct() to populate the timeline. Idempotent."""
        if not self._constructed:
            self.construct()
            self._constructed = True

    @property
    def total_duration(self) -> float:
        self.build()
        return self._now

    def state_at(self, time: float) -> None:
        """Mutate mobjects to their state at the given time.

        Rebuilds the timeline from scratch each call; call cheap since
        animations are pure state transitions.
        """
        # Reset by re-running construct fresh state would require more bookkeeping;
        # for now, drive animations forward assuming monotonic time progression.
        for start, anim in self._timeline:
            end = start + anim.duration
            if time >= end:
                anim.finish()
            elif time >= start:
                anim.update(time - start)
            # else: animation hasn't started yet; mobject keeps initial state.

    def draw(self, canvas: "skia.Canvas") -> None:
        """Draw all mobjects to the given Skia canvas."""
        self.root.draw(canvas, self.camera)
