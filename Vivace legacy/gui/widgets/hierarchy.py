"""HierarchyPanel: tree view of scene mobjects."""

from __future__ import annotations

from PyQt6.QtCore import Qt, pyqtSignal
from PyQt6.QtWidgets import (
    QTreeWidget, QTreeWidgetItem, QMenu, QAbstractItemView,
)

from gui.models.document import SceneDocument, ANIMATION_FOR_MOBJECT, ANIMATION_TYPES


class HierarchyPanel(QTreeWidget):
    """Tree showing all mobjects in the scene.

    Signals:
        mobject_selected(str | None) — id of selected mobject
        add_animation_requested(str, str) — (mobject_id, animation_type)
        remove_requested(str) — mobject_id to remove
        duplicate_requested(str) — mobject_id to duplicate
    """

    mobject_selected = pyqtSignal(object)       # str | None
    add_animation_requested = pyqtSignal(str, str)
    remove_requested = pyqtSignal(str)
    duplicate_requested = pyqtSignal(str)

    def __init__(self, doc: SceneDocument, parent=None) -> None:
        super().__init__(parent)
        self.doc = doc
        self.setHeaderLabel("Scene Objects")
        self.setSelectionMode(QAbstractItemView.SelectionMode.SingleSelection)
        self.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
        self.customContextMenuRequested.connect(self._context_menu)
        self.itemSelectionChanged.connect(self._on_selection_changed)
        self.refresh()

    def set_doc(self, doc: SceneDocument) -> None:
        self.doc = doc
        self.refresh()

    def refresh(self) -> None:
        """Rebuild tree from document."""
        selected_id = self._selected_id()
        self.blockSignals(True)
        self.clear()
        for mob in self.doc.mobjects:
            item = QTreeWidgetItem([mob.name, mob.type])
            item.setData(0, Qt.ItemDataRole.UserRole, mob.id)
            self.addTopLevelItem(item)
            # Show animations as child items
            for anim in self.doc.animations:
                if anim.target_id == mob.id:
                    child = QTreeWidgetItem([f"  {anim.type} @ {anim.start_time:.2f}s"])
                    child.setData(0, Qt.ItemDataRole.UserRole, f"anim:{anim.id}")
                    child.setForeground(0, self.palette().color(self.foregroundRole()).darker(140))
                    item.addChild(child)
            item.setExpanded(True)
            if mob.id == selected_id:
                self.setCurrentItem(item)
        self.blockSignals(False)

    def select_mobject(self, mid: str | None) -> None:
        """Programmatically select a mobject by id."""
        self.blockSignals(True)
        self.clearSelection()
        if mid:
            for i in range(self.topLevelItemCount()):
                item = self.topLevelItem(i)
                if item and item.data(0, Qt.ItemDataRole.UserRole) == mid:
                    self.setCurrentItem(item)
                    break
        self.blockSignals(False)

    # ---- private ---------------------------------------------------------

    def _selected_id(self) -> str | None:
        items = self.selectedItems()
        if not items:
            return None
        return items[0].data(0, Qt.ItemDataRole.UserRole)

    def _on_selection_changed(self) -> None:
        raw = self._selected_id()
        if raw and raw.startswith("anim:"):
            return  # animation child — don't emit mobject selection
        self.mobject_selected.emit(raw)

    def _context_menu(self, pos) -> None:
        item = self.itemAt(pos)
        if item is None:
            return
        raw = item.data(0, Qt.ItemDataRole.UserRole)
        if raw and raw.startswith("anim:"):
            return  # no context menu for animation children yet

        mid = raw
        mob = self.doc.get_mobject(mid)
        if mob is None:
            return

        menu = QMenu(self)

        # Add animation submenu
        add_anim = menu.addMenu("Add Animation")
        valid_anims = ANIMATION_FOR_MOBJECT.get(mob.type, ANIMATION_TYPES)
        for atype in valid_anims:
            action = add_anim.addAction(atype)
            action.triggered.connect(
                lambda checked, _mid=mid, _at=atype: self.add_animation_requested.emit(_mid, _at)
            )

        menu.addSeparator()
        dup = menu.addAction("Duplicate")
        dup.triggered.connect(lambda: self.duplicate_requested.emit(mid))
        rem = menu.addAction("Remove")
        rem.triggered.connect(lambda: self.remove_requested.emit(mid))

        menu.exec(self.viewport().mapToGlobal(pos))
