"""ObjectPalette: toolbar buttons for inserting new mobjects."""

from __future__ import annotations

from PyQt6.QtCore import pyqtSignal
from PyQt6.QtGui import QAction
from PyQt6.QtWidgets import QToolBar, QWidget

from gui.models.document import MOBJECT_TYPES


# Short display labels for the palette buttons
_LABELS: dict[str, str] = {
    "Text": "T",
    "Rectangle": "Rect",
    "Circle": "Circ",
    "RoundedRectangle": "RRect",
    "Arrow": "Arrow",
    "CodeBlock": "Code",
    "Variable": "Var",
}


class ObjectPalette(QToolBar):
    """Horizontal toolbar with one button per mobject type.

    When a button is clicked the toolbar emits `place_requested(type)` with
    the mobject type string.  The main window then activates "place mode" on
    the canvas so the next canvas click drops the object there.
    """

    place_requested = pyqtSignal(str)  # mobject type name

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__("Objects", parent)
        self.setMovable(False)

        # Keep track of which action is the "active" place mode button
        self._active_type: str | None = None

        for mtype in MOBJECT_TYPES:
            lbl = _LABELS.get(mtype, mtype)
            action = QAction(lbl, self)
            action.setToolTip(f"Place {mtype}")
            action.setCheckable(True)
            action.triggered.connect(
                lambda checked, t=mtype: self._on_clicked(t, checked)
            )
            self.addAction(action)

    def deactivate(self) -> None:
        """Turn off place mode for all buttons."""
        self._active_type = None
        for action in self.actions():
            action.setChecked(False)

    def _on_clicked(self, mtype: str, checked: bool) -> None:
        if checked:
            # Uncheck all others
            for action in self.actions():
                if action.text() != _LABELS.get(mtype, mtype):
                    action.setChecked(False)
            self._active_type = mtype
            self.place_requested.emit(mtype)
        else:
            self._active_type = None
            self.place_requested.emit("")  # empty string = cancel place mode
