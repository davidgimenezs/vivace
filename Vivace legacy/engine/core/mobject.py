"""Mobject: base class for anything renderable.

Every visual element (Text, Shape, CodeBlock, Variable, etc.) inherits from
Mobject. Mobjects know how to draw themselves to a Skia canvas given a Camera
for coordinate conversion.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Iterable

import numpy as np

if TYPE_CHECKING:
    import skia

    from engine.core.camera import Camera


class Mobject:
    """Base renderable object positioned in logical-space units."""

    def __init__(self) -> None:
        self.position: np.ndarray = np.array([0.0, 0.0])
        self.opacity: float = 1.0
        self.scale: float = 1.0
        self.rotation: float = 0.0  # radians
        self.children: list[Mobject] = []
        self.visible: bool = True

    # --- composition -------------------------------------------------------

    def add(self, *mobjects: Mobject) -> "Mobject":
        self.children.extend(mobjects)
        return self

    def remove(self, *mobjects: Mobject) -> "Mobject":
        for m in mobjects:
            if m in self.children:
                self.children.remove(m)
        return self

    def walk(self) -> Iterable["Mobject"]:
        """Yield self and all descendants in draw order."""
        yield self
        for child in self.children:
            yield from child.walk()

    # --- transforms --------------------------------------------------------

    def move_to(self, x: float, y: float) -> "Mobject":
        self.position = np.array([x, y], dtype=float)
        return self

    def shift(self, dx: float, dy: float) -> "Mobject":
        self.position = self.position + np.array([dx, dy], dtype=float)
        return self

    def set_opacity(self, opacity: float) -> "Mobject":
        self.opacity = float(np.clip(opacity, 0.0, 1.0))
        return self

    def set_scale(self, scale: float) -> "Mobject":
        self.scale = float(scale)
        return self

    # --- rendering hooks ---------------------------------------------------

    def draw(self, canvas: "skia.Canvas", camera: "Camera") -> None:
        """Draw self and children. Subclasses override `_draw_self`."""
        if not self.visible or self.opacity <= 0:
            return
        self._draw_self(canvas, camera)
        for child in self.children:
            child.draw(canvas, camera)

    def _draw_self(self, canvas: "skia.Canvas", camera: "Camera") -> None:
        """Override in subclasses. Default: draw nothing (group container)."""
        return

    # --- state ------------------------------------------------------------

    def copy_state(self) -> dict:
        """Snapshot of animatable state. Used by Transform-like animations."""
        return {
            "position": self.position.copy(),
            "opacity": self.opacity,
            "scale": self.scale,
            "rotation": self.rotation,
        }

    def apply_state(self, state: dict) -> None:
        self.position = state["position"].copy()
        self.opacity = state["opacity"]
        self.scale = state["scale"]
        self.rotation = state["rotation"]
