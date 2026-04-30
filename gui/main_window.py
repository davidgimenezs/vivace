"""MainWindow: the application shell."""

from __future__ import annotations

import os
import json
from pathlib import Path

from PyQt6.QtCore import Qt, QThread, pyqtSignal, QObject
from PyQt6.QtGui import QAction, QKeySequence, QCloseEvent
from PyQt6.QtWidgets import (
    QMainWindow, QWidget, QSplitter, QVBoxLayout, QHBoxLayout,
    QToolBar, QComboBox, QLabel, QFileDialog, QMessageBox,
    QDialog, QDialogButtonBox, QFormLayout, QLineEdit,
    QProgressDialog, QInputDialog, QApplication,
)

from engine.core.format import FORMATS

from gui.models.document import SceneDocument, MOBJECT_DEFAULTS, ANIMATION_DEFAULTS
from gui.widgets.canvas import SkiaCanvas
from gui.widgets.timeline import TimelineWidget
from gui.widgets.hierarchy import HierarchyPanel
from gui.widgets.properties import PropertiesPanel
from gui.widgets.palette import ObjectPalette
from gui.codegen import generate_python


# ---------------------------------------------------------------------------
# Background render worker
# ---------------------------------------------------------------------------

class _RenderWorker(QObject):
    finished = pyqtSignal()
    error = pyqtSignal(str)
    progress = pyqtSignal(int)  # 0-100

    def __init__(self, doc: SceneDocument, output_path: str, quality: str) -> None:
        super().__init__()
        self.doc = doc
        self.output_path = output_path
        self.quality = quality

    def run(self) -> None:
        try:
            from engine.core.format import get_format
            from engine.core.renderer import Renderer
            from gui.models.preview import build_scene

            scene = build_scene(self.doc)
            scene.build()
            fmt = get_format(self.doc.format_name)
            r = Renderer(scene, self.output_path, format=fmt, quality=self.quality)
            r.render()
            self.finished.emit()
        except Exception as exc:
            self.error.emit(str(exc))


# ---------------------------------------------------------------------------
# "New Animation" dialog
# ---------------------------------------------------------------------------

class _AddAnimDialog(QDialog):
    """Simple dialog to choose start time and duration when adding animation."""

    def __init__(self, anim_type: str, mob_name: str, parent=None) -> None:
        super().__init__(parent)
        self.setWindowTitle(f"Add {anim_type}")
        form = QFormLayout(self)

        self._start = QLineEdit("0.0")
        self._dur = QLineEdit("1.0")
        form.addRow("Start time (s):", self._start)
        form.addRow("Duration (s):", self._dur)

        bb = QDialogButtonBox(
            QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel
        )
        bb.accepted.connect(self.accept)
        bb.rejected.connect(self.reject)
        form.addRow(bb)

    @property
    def start_time(self) -> float:
        try:
            return float(self._start.text())
        except ValueError:
            return 0.0

    @property
    def duration(self) -> float:
        try:
            return max(0.1, float(self._dur.text()))
        except ValueError:
            return 1.0


# ---------------------------------------------------------------------------
# Main window
# ---------------------------------------------------------------------------

class MainWindow(QMainWindow):
    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle("Animation Engine")
        self.resize(1400, 800)

        self._doc = SceneDocument()
        self._file_path: str | None = None
        self._dirty: bool = False
        self._pending_place_type: str | None = None

        self._build_ui()
        self._wire_signals()
        self._refresh_all()

    # ------------------------------------------------------------------
    # UI construction
    # ------------------------------------------------------------------

    def _build_ui(self) -> None:
        # Menu bar
        self._build_menus()

        # Object palette toolbar (top)
        self._palette = ObjectPalette(self)
        self.addToolBar(Qt.ToolBarArea.TopToolBarArea, self._palette)

        # Format/quality toolbar (also top)
        self._build_format_toolbar()

        # Central area: splitter
        central = QWidget()
        self.setCentralWidget(central)
        vbox = QVBoxLayout(central)
        vbox.setContentsMargins(0, 0, 0, 0)
        vbox.setSpacing(0)

        # Top: hierarchy | canvas | properties
        self._h_split = QSplitter(Qt.Orientation.Horizontal)

        self._hierarchy = HierarchyPanel(self._doc)
        self._hierarchy.setMinimumWidth(160)
        self._hierarchy.setMaximumWidth(260)

        self._canvas = SkiaCanvas(self._doc)

        self._props = PropertiesPanel(self._doc)
        self._props.setMinimumWidth(220)
        self._props.setMaximumWidth(320)

        self._h_split.addWidget(self._hierarchy)
        self._h_split.addWidget(self._canvas)
        self._h_split.addWidget(self._props)
        self._h_split.setStretchFactor(0, 0)
        self._h_split.setStretchFactor(1, 1)
        self._h_split.setStretchFactor(2, 0)

        # Bottom: timeline
        self._timeline = TimelineWidget(self._doc)

        v_split = QSplitter(Qt.Orientation.Vertical)
        v_split.addWidget(self._h_split)
        v_split.addWidget(self._timeline)
        v_split.setStretchFactor(0, 3)
        v_split.setStretchFactor(1, 1)

        vbox.addWidget(v_split)

        # Status bar
        self.statusBar().showMessage("Ready")

    def _build_menus(self) -> None:
        mb = self.menuBar()

        # File
        file_menu = mb.addMenu("&File")

        new_act = QAction("&New", self)
        new_act.setShortcut(QKeySequence.StandardKey.New)
        new_act.triggered.connect(self._on_new)
        file_menu.addAction(new_act)

        open_act = QAction("&Open...", self)
        open_act.setShortcut(QKeySequence.StandardKey.Open)
        open_act.triggered.connect(self._on_open)
        file_menu.addAction(open_act)

        file_menu.addSeparator()

        save_act = QAction("&Save", self)
        save_act.setShortcut(QKeySequence.StandardKey.Save)
        save_act.triggered.connect(self._on_save)
        file_menu.addAction(save_act)

        saveas_act = QAction("Save &As...", self)
        saveas_act.setShortcut(QKeySequence("Ctrl+Shift+S"))
        saveas_act.triggered.connect(self._on_save_as)
        file_menu.addAction(saveas_act)

        file_menu.addSeparator()

        export_act = QAction("&Export Python...", self)
        export_act.triggered.connect(self._on_export_python)
        file_menu.addAction(export_act)

        file_menu.addSeparator()

        exit_act = QAction("E&xit", self)
        exit_act.setShortcut(QKeySequence.StandardKey.Quit)
        exit_act.triggered.connect(self.close)
        file_menu.addAction(exit_act)

        # Render
        render_menu = mb.addMenu("&Render")
        render_act = QAction("&Render...", self)
        render_act.setShortcut(QKeySequence("Ctrl+R"))
        render_act.triggered.connect(self._on_render)
        render_menu.addAction(render_act)

    def _build_format_toolbar(self) -> None:
        tb = QToolBar("Render Settings", self)
        tb.setMovable(False)

        tb.addWidget(QLabel("Format: "))
        self._format_combo = QComboBox()
        for name in FORMATS:
            self._format_combo.addItem(name)
        self._format_combo.setCurrentText(self._doc.format_name)
        self._format_combo.currentTextChanged.connect(self._on_format_changed)
        tb.addWidget(self._format_combo)

        tb.addWidget(QLabel("  Quality: "))
        self._quality_combo = QComboBox()
        self._quality_combo.addItems(["low", "medium", "high"])
        self._quality_combo.setCurrentText("high")
        tb.addWidget(self._quality_combo)

        self.addToolBar(Qt.ToolBarArea.TopToolBarArea, tb)

    # ------------------------------------------------------------------
    # Signal wiring
    # ------------------------------------------------------------------

    def _wire_signals(self) -> None:
        # Canvas
        self._canvas.mobject_selected.connect(self._on_canvas_selection)
        self._canvas.mobject_moved.connect(self._on_mobject_moved)
        self._canvas.place_requested.connect(self._on_place_requested)

        # Timeline
        self._timeline.scrubber_moved.connect(self._on_scrubber_moved)
        self._timeline.animation_selected.connect(self._on_animation_selected)

        # Hierarchy
        self._hierarchy.mobject_selected.connect(self._on_hierarchy_selection)
        self._hierarchy.add_animation_requested.connect(self._on_add_animation)
        self._hierarchy.remove_requested.connect(self._on_remove_mobject)
        self._hierarchy.duplicate_requested.connect(self._on_duplicate_mobject)

        # Properties
        self._props.changed.connect(self._on_props_changed)

        # Palette
        self._palette.place_requested.connect(self._on_palette_place)

    # ------------------------------------------------------------------
    # Refresh helpers
    # ------------------------------------------------------------------

    def _refresh_all(self) -> None:
        self._hierarchy.refresh()
        self._timeline.refresh()
        self._canvas.refresh()

    def _mark_dirty(self) -> None:
        self._dirty = True
        title = "Animation Engine"
        if self._file_path:
            title += f" — {Path(self._file_path).name}"
        self.setWindowTitle(title + " *")

    # ------------------------------------------------------------------
    # File menu handlers
    # ------------------------------------------------------------------

    def _on_new(self) -> None:
        if not self._confirm_discard():
            return
        name, ok = QInputDialog.getText(self, "New Scene", "Scene name:", text="MyScene")
        if not ok or not name.strip():
            return
        self._doc = SceneDocument(name=name.strip())
        self._file_path = None
        self.setWindowTitle("Animation Engine")
        self._dirty = False
        self._apply_doc()

    def _on_open(self) -> None:
        if not self._confirm_discard():
            return
        path, _ = QFileDialog.getOpenFileName(
            self, "Open Scene", "", "JSON Files (*.json);;All Files (*)"
        )
        if not path:
            return
        try:
            self._doc = SceneDocument.load(path)
            self._file_path = path
            self.setWindowTitle(f"Animation Engine — {Path(path).name}")
            self._dirty = False
            self._apply_doc()
        except Exception as exc:
            QMessageBox.critical(self, "Error", f"Could not open file:\n{exc}")

    def _on_save(self) -> None:
        if self._file_path:
            self._save_to(self._file_path)
        else:
            self._on_save_as()

    def _on_save_as(self) -> None:
        path, _ = QFileDialog.getSaveFileName(
            self, "Save Scene", "", "JSON Files (*.json);;All Files (*)"
        )
        if not path:
            return
        if not path.endswith(".json"):
            path += ".json"
        self._save_to(path)

    def _save_to(self, path: str) -> None:
        try:
            self._doc.save(path)
            self._file_path = path
            self._dirty = False
            self.setWindowTitle(f"Animation Engine — {Path(path).name}")
            self.statusBar().showMessage(f"Saved: {path}")
        except Exception as exc:
            QMessageBox.critical(self, "Error", f"Could not save:\n{exc}")

    def _on_export_python(self) -> None:
        path, _ = QFileDialog.getSaveFileName(
            self, "Export Python", "", "Python Files (*.py);;All Files (*)"
        )
        if not path:
            return
        if not path.endswith(".py"):
            path += ".py"
        try:
            code = generate_python(self._doc)
            Path(path).write_text(code, encoding="utf-8")
            self.statusBar().showMessage(f"Exported: {path}")
        except Exception as exc:
            QMessageBox.critical(self, "Error", f"Could not export:\n{exc}")

    def _on_render(self) -> None:
        path, _ = QFileDialog.getSaveFileName(
            self, "Render Video", "", "MP4 Files (*.mp4);;All Files (*)"
        )
        if not path:
            return
        if not path.endswith(".mp4"):
            path += ".mp4"

        quality = self._quality_combo.currentText()

        progress = QProgressDialog("Rendering...", "Cancel", 0, 0, self)
        progress.setWindowModality(Qt.WindowModality.WindowModal)
        progress.setWindowTitle("Rendering")
        progress.setMinimumDuration(0)
        progress.setValue(0)
        progress.show()

        self._render_thread = QThread()
        self._render_worker = _RenderWorker(self._doc, path, quality)
        self._render_worker.moveToThread(self._render_thread)
        self._render_thread.started.connect(self._render_worker.run)
        self._render_worker.finished.connect(self._render_thread.quit)
        self._render_worker.error.connect(self._render_thread.quit)
        self._render_worker.finished.connect(
            lambda: self._on_render_done(path, progress)
        )
        self._render_worker.error.connect(
            lambda msg: self._on_render_error(msg, progress)
        )
        progress.canceled.connect(self._render_thread.quit)
        self._render_thread.start()

    def _on_render_done(self, path: str, progress: QProgressDialog) -> None:
        progress.close()
        self.statusBar().showMessage(f"Rendered: {path}")
        QMessageBox.information(self, "Render Complete", f"Video saved to:\n{path}")

    def _on_render_error(self, msg: str, progress: QProgressDialog) -> None:
        progress.close()
        QMessageBox.critical(self, "Render Error", f"Render failed:\n{msg}")

    # ------------------------------------------------------------------
    # Format change
    # ------------------------------------------------------------------

    def _on_format_changed(self, name: str) -> None:
        self._doc.format_name = name
        self._canvas.invalidate()
        self._mark_dirty()

    # ------------------------------------------------------------------
    # Canvas signals
    # ------------------------------------------------------------------

    def _on_canvas_selection(self, mid: str | None) -> None:
        self._hierarchy.select_mobject(mid)
        if mid:
            self._props.show_mobject(mid)
        else:
            self._props.clear()

    def _on_mobject_moved(self, mid: str, x: float, y: float) -> None:
        self._props.refresh_position(x, y)
        self._mark_dirty()

    def _on_place_requested(self, x: float, y: float) -> None:
        if self._pending_place_type is None:
            return
        mtype = self._pending_place_type
        from gui.models.document import MobjectEntry
        entry = MobjectEntry.create(mtype)
        entry.props["position"] = [round(x, 3), round(y, 3)]
        # Give a sensible default name
        count = sum(1 for m in self._doc.mobjects if m.type == mtype)
        entry.name = f"{mtype}{count + 1}"
        self._doc.add_mobject(entry)
        self._palette.deactivate()
        self._pending_place_type = None
        self._canvas.set_place_mode(False)
        self._canvas.invalidate()
        self._refresh_all()
        self._mark_dirty()
        # Auto-select the new object
        self._canvas.selected_id = entry.id
        self._props.show_mobject(entry.id)
        self._hierarchy.select_mobject(entry.id)
        self._canvas.update()

    # ------------------------------------------------------------------
    # Timeline signals
    # ------------------------------------------------------------------

    def _on_scrubber_moved(self, t: float) -> None:
        self._canvas.set_time(t)

    def _on_animation_selected(self, anim) -> None:
        if anim is not None:
            self._props.show_animation(anim)

    # ------------------------------------------------------------------
    # Hierarchy signals
    # ------------------------------------------------------------------

    def _on_hierarchy_selection(self, mid: str | None) -> None:
        self._canvas.selected_id = mid
        self._canvas.update()
        if mid:
            self._props.show_mobject(mid)
        else:
            self._props.clear()

    def _on_add_animation(self, mob_id: str, anim_type: str) -> None:
        mob = self._doc.get_mobject(mob_id)
        if mob is None:
            return
        dlg = _AddAnimDialog(anim_type, mob.name, self)
        if dlg.exec() != QDialog.DialogCode.Accepted:
            return
        from gui.models.document import AnimationEntry
        entry = AnimationEntry.create(anim_type, mob_id, dlg.start_time)
        entry.duration = dlg.duration
        self._doc.add_animation(entry)
        self._canvas.invalidate()
        self._refresh_all()
        self._mark_dirty()

    def _on_remove_mobject(self, mob_id: str) -> None:
        mob = self._doc.get_mobject(mob_id)
        if mob is None:
            return
        ret = QMessageBox.question(
            self, "Remove Object",
            f"Remove '{mob.name}' and all its animations?",
        )
        if ret != QMessageBox.StandardButton.Yes:
            return
        self._doc.remove_mobject(mob_id)
        if self._canvas.selected_id == mob_id:
            self._canvas.selected_id = None
            self._props.clear()
        self._canvas.invalidate()
        self._refresh_all()
        self._mark_dirty()

    def _on_duplicate_mobject(self, mob_id: str) -> None:
        mob = self._doc.get_mobject(mob_id)
        if mob is None:
            return
        import copy, uuid
        from gui.models.document import MobjectEntry
        new_entry = MobjectEntry(
            id=str(uuid.uuid4()),
            type=mob.type,
            name=mob.name + "_copy",
            props=copy.deepcopy(mob.props),
        )
        # Offset position slightly
        pos = new_entry.props.get("position", [0.0, 0.0])
        new_entry.props["position"] = [pos[0] + 0.3, pos[1] - 0.3]
        self._doc.add_mobject(new_entry)
        self._canvas.invalidate()
        self._refresh_all()
        self._mark_dirty()

    # ------------------------------------------------------------------
    # Properties changed
    # ------------------------------------------------------------------

    def _on_props_changed(self) -> None:
        # Properties always change something; force scene rebuild
        self._canvas.invalidate()
        self._mark_dirty()

    # ------------------------------------------------------------------
    # Palette
    # ------------------------------------------------------------------

    def _on_palette_place(self, mtype: str) -> None:
        if not mtype:
            self._pending_place_type = None
            self._canvas.set_place_mode(False)
            self.statusBar().showMessage("Place mode cancelled")
        else:
            self._pending_place_type = mtype
            self._canvas.set_place_mode(True)
            self.statusBar().showMessage(f"Click canvas to place {mtype}")

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _apply_doc(self) -> None:
        """Push a new doc to all widgets."""
        self._canvas.set_doc(self._doc)
        self._canvas.invalidate()
        self._hierarchy.set_doc(self._doc)
        self._props.set_doc(self._doc)
        self._timeline.set_doc(self._doc)
        self._format_combo.setCurrentText(self._doc.format_name)
        self._refresh_all()

    def _confirm_discard(self) -> bool:
        if not self._dirty:
            return True
        ret = QMessageBox.question(
            self,
            "Unsaved Changes",
            "You have unsaved changes. Discard them?",
            QMessageBox.StandardButton.Discard | QMessageBox.StandardButton.Cancel,
        )
        return ret == QMessageBox.StandardButton.Discard

    def closeEvent(self, event: QCloseEvent) -> None:
        if self._confirm_discard():
            event.accept()
        else:
            event.ignore()
