"""gui/main.py — entrypoint for the Animation Engine visual editor.

Run with:  uv run animate-gui
"""

from __future__ import annotations

import sys
import os


def main() -> None:
    # Ensure stdout/stderr are UTF-8 on Windows
    if sys.platform == "win32":
        import io
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
        sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

    from PyQt6.QtWidgets import QApplication
    from PyQt6.QtCore import Qt

    # High DPI
    os.environ.setdefault("QT_AUTO_SCREEN_SCALE_FACTOR", "1")

    app = QApplication(sys.argv)
    app.setApplicationName("Animation Engine")
    app.setOrganizationName("AnimationEngine")

    # Dark style sheet (minimal)
    app.setStyleSheet(_DARK_STYLE)

    from gui.main_window import MainWindow
    window = MainWindow()
    window.show()

    sys.exit(app.exec())


_DARK_STYLE = """
QWidget {
    background-color: #1e2028;
    color: #c8d0e0;
    font-family: "Segoe UI", sans-serif;
    font-size: 12px;
}
QMainWindow {
    background-color: #181a20;
}
QMenuBar {
    background-color: #181a20;
    color: #c8d0e0;
}
QMenuBar::item:selected {
    background-color: #2a2d38;
}
QMenu {
    background-color: #22252f;
    border: 1px solid #3a3d4a;
}
QMenu::item:selected {
    background-color: #3a5a8a;
}
QToolBar {
    background-color: #20232c;
    border-bottom: 1px solid #30333f;
    spacing: 4px;
    padding: 2px;
}
QToolBar QToolButton {
    background-color: #2a2d38;
    border: 1px solid #3a3d4a;
    border-radius: 3px;
    padding: 3px 8px;
    color: #c8d0e0;
}
QToolBar QToolButton:checked {
    background-color: #3a5a8a;
    border: 1px solid #5a7aba;
}
QToolBar QToolButton:hover {
    background-color: #353848;
}
QComboBox {
    background-color: #2a2d38;
    border: 1px solid #3a3d4a;
    border-radius: 3px;
    padding: 2px 6px;
    color: #c8d0e0;
}
QComboBox QAbstractItemView {
    background-color: #22252f;
    selection-background-color: #3a5a8a;
}
QTreeWidget {
    background-color: #1c1f28;
    border: none;
    color: #c8d0e0;
}
QTreeWidget::item:selected {
    background-color: #2a4a7a;
}
QScrollArea {
    border: none;
}
QPushButton {
    background-color: #2a2d38;
    border: 1px solid #3a3d4a;
    border-radius: 3px;
    padding: 4px 12px;
    color: #c8d0e0;
}
QPushButton:hover {
    background-color: #353848;
}
QPushButton:pressed {
    background-color: #3a5a8a;
}
QLineEdit, QSpinBox, QDoubleSpinBox {
    background-color: #2a2d38;
    border: 1px solid #3a3d4a;
    border-radius: 3px;
    padding: 2px 6px;
    color: #c8d0e0;
}
QSplitter::handle {
    background-color: #30333f;
}
QStatusBar {
    background-color: #181a20;
    color: #6a7090;
}
QCheckBox::indicator {
    width: 14px;
    height: 14px;
    border: 1px solid #3a3d4a;
    background-color: #2a2d38;
    border-radius: 2px;
}
QCheckBox::indicator:checked {
    background-color: #3a5a8a;
}
"""


if __name__ == "__main__":
    main()
