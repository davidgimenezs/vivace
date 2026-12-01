"""PropertiesPanel: dynamic form for editing a selected MobjectEntry or AnimationEntry."""

from __future__ import annotations

from PyQt6.QtCore import pyqtSignal, Qt
from PyQt6.QtGui import QColor, QIntValidator, QDoubleValidator
from PyQt6.QtWidgets import (
    QWidget, QVBoxLayout, QFormLayout, QLabel, QLineEdit,
    QCheckBox, QComboBox, QDoubleSpinBox, QSpinBox,
    QScrollArea, QGroupBox, QPushButton, QHBoxLayout, QColorDialog,
)

from gui.models.document import (
    SceneDocument, MobjectEntry, AnimationEntry, EASING_OPTIONS,
)


class _ColorButton(QPushButton):
    """A button that shows a color and opens a color-picker."""
    color_changed = pyqtSignal(list)  # [r, g, b]

    def __init__(self, color: list[int] | None, parent=None) -> None:
        super().__init__(parent)
        self._color = color
        self._update_ui()
        self.clicked.connect(self._pick)

    def set_color(self, color: list[int] | None) -> None:
        self._color = color
        self._update_ui()

    def _update_ui(self) -> None:
        if self._color is None:
            self.setText("None")
            self.setStyleSheet("")
        else:
            r, g, b = self._color
            self.setText(f"rgb({r},{g},{b})")
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            fg = "#000" if lum > 140 else "#fff"
            self.setStyleSheet(f"background:rgb({r},{g},{b}); color:{fg};")

    def _pick(self) -> None:
        initial = QColor(*(self._color or [128, 128, 128]))
        c = QColorDialog.getColor(initial, self)
        if c.isValid():
            self._color = [c.red(), c.green(), c.blue()]
            self._update_ui()
            self.color_changed.emit(self._color)


class PropertiesPanel(QScrollArea):
    """Shows and edits properties of whatever is selected.

    Signals:
        changed() — any property was edited; triggers canvas refresh
    """

    changed = pyqtSignal()

    def __init__(self, doc: SceneDocument, parent=None) -> None:
        super().__init__(parent)
        self.doc = doc
        self._target: MobjectEntry | AnimationEntry | None = None
        self._suppress = False
        # Track position spin-boxes for live drag updates: dict[idx -> QDoubleSpinBox]
        self._position_spins: dict[int, QDoubleSpinBox] = {}

        inner = QWidget()
        self._layout = QVBoxLayout(inner)
        self._layout.setAlignment(Qt.AlignmentFlag.AlignTop)
        self._layout.setSpacing(4)
        inner.setMinimumWidth(220)
        self.setWidget(inner)
        self.setWidgetResizable(True)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)

        self._show_placeholder()

    def set_doc(self, doc: SceneDocument) -> None:
        self.doc = doc
        self.clear()

    def show_mobject(self, mid: str | None) -> None:
        if mid is None:
            self.clear()
            return
        entry = self.doc.get_mobject(mid)
        if entry is None:
            self.clear()
            return
        self._target = entry
        self._rebuild(entry.props, title=f"{entry.type}: {entry.name}")

    def show_animation(self, anim: AnimationEntry | None) -> None:
        if anim is None:
            self.clear()
            return
        self._target = anim
        props = {
            "start_time": anim.start_time,
            "duration": anim.duration,
            **anim.props,
        }
        self._rebuild(props, title=f"{anim.type} animation")

    def clear(self) -> None:
        self._target = None
        self._clear_layout()
        self._show_placeholder()

    def _show_placeholder(self) -> None:
        """Add a fresh placeholder label to the cleared layout."""
        lbl = QLabel("Select an object or animation")
        lbl.setWordWrap(True)
        lbl.setStyleSheet("color: #666; padding: 12px;")
        self._layout.addWidget(lbl)

    def refresh_position(self, x: float, y: float) -> None:
        """Update the live position spin-boxes during canvas drag."""
        if not isinstance(self._target, MobjectEntry):
            return
        self._target.props["position"] = [round(x, 3), round(y, 3)]
        self._suppress = True
        sp_x = self._position_spins.get(0)
        sp_y = self._position_spins.get(1)
        if sp_x is not None:
            sp_x.setValue(x)
        if sp_y is not None:
            sp_y.setValue(y)
        self._suppress = False

    # ---- internal -------------------------------------------------------

    def _clear_layout(self) -> None:
        while self._layout.count():
            item = self._layout.takeAt(0)
            if item.widget():
                item.widget().deleteLater()

    def _rebuild(self, props: dict, title: str) -> None:
        self._suppress = True
        self._clear_layout()
        self._position_spins.clear()

        header = QLabel(f"<b>{title}</b>")
        header.setStyleSheet("padding: 4px; color: #c0c8e0;")
        self._layout.addWidget(header)

        self._build_form(props)
        self._layout.addStretch()
        self._suppress = False

    def _build_form(self, props: dict) -> None:
        """Recursively build form fields for a props dict."""
        # Group position together
        pos_keys = {"position", "start", "end", "to"}
        other_keys = [k for k in props if k not in pos_keys]
        position_keys = [k for k in props if k in pos_keys]

        for key in position_keys + other_keys:
            val = props[key]
            self._add_field(props, key, val)

    def _add_field(self, props: dict, key: str, val) -> None:
        if isinstance(val, bool):
            widget = QCheckBox()
            widget.setChecked(val)
            widget.stateChanged.connect(lambda s, k=key: self._on_bool(props, k, s))
            self._wrap(key, widget)

        elif isinstance(val, float):
            widget = self._spin(val, -999.0, 999.0)
            widget.valueChanged.connect(lambda v, k=key: self._on_float(props, k, v))
            self._wrap(key, widget)

        elif isinstance(val, int):
            widget = QSpinBox()
            widget.setRange(-9999, 9999)
            widget.setValue(val)
            widget.valueChanged.connect(lambda v, k=key: self._on_int(props, k, v))
            self._wrap(key, widget)

        elif isinstance(val, str):
            if key == "easing":
                widget = QComboBox()
                widget.addItems(EASING_OPTIONS)
                if val in EASING_OPTIONS:
                    widget.setCurrentText(val)
                widget.currentTextChanged.connect(lambda t, k=key: self._on_str(props, k, t))
            elif key == "language":
                widget = QComboBox()
                widget.addItems(["python", "c", "java", "cpp", "text"])
                widget.setCurrentText(val)
                widget.currentTextChanged.connect(lambda t, k=key: self._on_str(props, k, t))
            else:
                widget = QLineEdit(val)
                widget.textChanged.connect(lambda t, k=key: self._on_str(props, k, t))
            self._wrap(key, widget)

        elif val is None:
            # None usually means "no color" or "no value"
            btn = _ColorButton(None)
            btn.color_changed.connect(lambda c, k=key: self._on_list(props, k, c))
            self._wrap(key, btn)

        elif isinstance(val, list):
            if len(val) == 3 and all(isinstance(v, (int, float)) for v in val):
                # Could be [r,g,b] color or [x,y,z] coord
                if key in ("color", "fill_color", "stroke_color"):
                    btn = _ColorButton([int(v) for v in val])
                    btn.color_changed.connect(lambda c, k=key: self._on_list(props, k, c))
                    self._wrap(key, btn)
                else:
                    # 3-component vector
                    row = QWidget()
                    hl = QHBoxLayout(row)
                    hl.setContentsMargins(0, 0, 0, 0)
                    labels = ["x", "y", "z"] if len(val) == 3 else [str(i) for i in range(len(val))]
                    for idx, (lbl, v) in enumerate(zip(labels, val)):
                        hl.addWidget(QLabel(lbl))
                        sp = self._spin(float(v), -999.0, 999.0)
                        sp.valueChanged.connect(
                            lambda fv, k=key, i=idx: self._on_list_item(props, k, i, fv)
                        )
                        hl.addWidget(sp)
                    self._wrap(key, row)
            elif len(val) == 2 and all(isinstance(v, (int, float)) for v in val):
                # [x, y] vector
                row = QWidget()
                hl = QHBoxLayout(row)
                hl.setContentsMargins(0, 0, 0, 0)
                for idx, (lbl, v) in enumerate(zip(["x", "y"], val)):
                    hl.addWidget(QLabel(lbl))
                    sp = self._spin(float(v), -999.0, 999.0)
                    sp.valueChanged.connect(
                        lambda fv, k=key, i=idx: self._on_list_item(props, k, i, fv)
                    )
                    hl.addWidget(sp)
                    if key == "position":
                        self._position_spins[idx] = sp
                self._wrap(key, row)
            else:
                lbl = QLabel(str(val))
                lbl.setStyleSheet("color: #888;")
                self._wrap(key, lbl)

    def _wrap(self, label: str, widget: QWidget) -> None:
        row = QWidget()
        hl = QHBoxLayout(row)
        hl.setContentsMargins(2, 1, 2, 1)
        lbl = QLabel(label)
        lbl.setFixedWidth(90)
        lbl.setStyleSheet("color: #8090b0; font-size: 11px;")
        hl.addWidget(lbl)
        hl.addWidget(widget)
        self._layout.addWidget(row)

    @staticmethod
    def _spin(val: float, lo: float, hi: float) -> QDoubleSpinBox:
        sp = QDoubleSpinBox()
        sp.setRange(lo, hi)
        sp.setDecimals(3)
        sp.setSingleStep(0.1)
        sp.setValue(val)
        return sp

    # ---- change handlers ------------------------------------------------

    def _emit(self) -> None:
        if not self._suppress:
            self.changed.emit()

    def _on_bool(self, props, key, state) -> None:
        props[key] = bool(state)
        self._emit()

    def _on_float(self, props, key, val) -> None:
        props[key] = val
        self._emit()

    def _on_int(self, props, key, val) -> None:
        props[key] = val
        self._emit()

    def _on_str(self, props, key, val) -> None:
        props[key] = val
        self._emit()

    def _on_list(self, props, key, val) -> None:
        props[key] = val
        self._emit()

    def _on_list_item(self, props, key, idx, val) -> None:
        lst = props.get(key, [])
        if isinstance(lst, list) and idx < len(lst):
            lst[idx] = val
            props[key] = lst
        self._emit()
