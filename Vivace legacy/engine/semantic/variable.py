"""Variable: a named box holding a value, drawn as a labeled rectangle."""

from __future__ import annotations

from typing import Any

import numpy as np

from engine.core.mobject import Mobject
from engine.primitives.shape import RoundedRectangle
from engine.primitives.text import Text


class Variable(Mobject):
    """A labeled box that displays a name and its current value.

    Layout:
        ┌────────────┐
        │    name    │   <- label above
        ├────────────┤
        │   value    │   <- box with value inside
        └────────────┘
    """

    def __init__(
        self,
        name: str,
        value: Any = None,
        *,
        box_width: float = 1.6,
        box_height: float = 0.8,
        label_color: tuple[int, int, int] = (150, 200, 255),
        value_color: tuple[int, int, int] = (235, 235, 235),
        box_color: tuple[int, int, int] = (60, 65, 75),
    ) -> None:
        super().__init__()
        self.name = name
        self._value = value
        self.box_width = box_width
        self.box_height = box_height

        self.label = Text(name, size=0.3, color=label_color, bold=True)
        self.box = RoundedRectangle(
            width=box_width,
            height=box_height,
            fill_color=box_color,
            stroke_color=(180, 180, 180),
            stroke_width=0.03,
            corner_radius=0.12,
        )
        self.value_text = Text(
            _format_value(value),
            size=0.38,
            color=value_color,
        )

        self.add(self.box, self.label, self.value_text)
        self._refresh_layout()

    # --- value accessor ---------------------------------------------------

    @property
    def value(self) -> Any:
        return self._value

    @value.setter
    def value(self, new_value: Any) -> None:
        self._value = new_value
        self.value_text.text = _format_value(new_value)

    # --- layout -----------------------------------------------------------

    def move_to(self, x: float, y: float) -> "Variable":  # type: ignore[override]
        super().move_to(x, y)
        self._refresh_layout()
        return self

    def shift(self, dx: float, dy: float) -> "Variable":  # type: ignore[override]
        super().shift(dx, dy)
        self._refresh_layout()
        return self

    def _refresh_layout(self) -> None:
        cx, cy = self.position
        self.box.position = np.array([cx, cy])
        self.value_text.position = np.array([cx, cy])
        self.label.position = np.array([cx, cy + self.box_height / 2 + 0.25])


def _format_value(value: Any) -> str:
    if value is None:
        return "?"
    if isinstance(value, str):
        return repr(value)
    return str(value)
