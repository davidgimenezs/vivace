"""TimelineWidget: shows animations as colored blocks + a scrubber."""

from __future__ import annotations

from PyQt6.QtCore import Qt, QRect, QPoint, pyqtSignal
from PyQt6.QtGui import QColor, QPainter, QPen, QBrush, QFont, QFontMetrics, QPolygon
from PyQt6.QtWidgets import (
    QWidget, QScrollArea, QVBoxLayout, QSizePolicy,
)

from gui.models.document import SceneDocument, AnimationEntry

# Color palette for animation block types
ANIM_COLORS: dict[str, QColor] = {
    "FadeIn":         QColor(80,  160, 100),
    "FadeOut":        QColor(160, 80,  80),
    "Move":           QColor(80,  120, 200),
    "Scale":          QColor(160, 120, 200),
    "Rotate":         QColor(200, 140, 60),
    "WriteCode":      QColor(60,  160, 180),
    "HighlightLine":  QColor(200, 180, 60),
    "HighlightToken": QColor(220, 160, 60),
    "Assign":         QColor(100, 200, 160),
}

TRACK_HEIGHT = 28
HEADER_WIDTH = 120
PIXELS_PER_SEC = 80   # default zoom


class _TimelineInner(QWidget):
    """The actual painted timeline surface (placed inside a scroll area)."""

    scrubber_moved = pyqtSignal(float)
    animation_selected = pyqtSignal(object)   # AnimationEntry | None

    def __init__(self, doc: SceneDocument, parent=None) -> None:
        super().__init__(parent)
        self.doc = doc
        self.current_time: float = 0.0
        self.selected_anim_id: str | None = None
        self._dragging_scrubber = False
        self.setMinimumHeight(40)
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Minimum)
        self._recompute_size()

    def set_doc(self, doc: SceneDocument) -> None:
        self.doc = doc
        self.selected_anim_id = None
        self._recompute_size()
        self.update()

    def set_time(self, t: float) -> None:
        self.current_time = t
        self.update()

    def _recompute_size(self) -> None:
        total = self.doc.total_duration
        n_tracks = len(self.doc.mobjects)
        w = HEADER_WIDTH + int(total * PIXELS_PER_SEC) + 40
        h = max(80, (n_tracks + 1) * TRACK_HEIGHT + TRACK_HEIGHT)
        self.setMinimumSize(w, h)
        self.resize(w, h)

    # ---- rendering -------------------------------------------------------

    def paintEvent(self, event) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        w, h = self.width(), self.height()
        painter.fillRect(0, 0, w, h, QColor(28, 30, 36))

        font = QFont("Segoe UI", 8)
        painter.setFont(font)

        # Draw time ruler (top strip)
        painter.fillRect(0, 0, w, TRACK_HEIGHT, QColor(22, 24, 30))
        painter.setPen(QPen(QColor(100, 105, 120)))
        total = max(self.doc.total_duration, 1.0)
        t = 0.0
        while t <= total + 0.01:
            x = HEADER_WIDTH + int(t * PIXELS_PER_SEC)
            painter.drawLine(x, 0, x, TRACK_HEIGHT)
            painter.drawText(x + 2, TRACK_HEIGHT - 6, f"{t:.1f}s")
            t += 1.0

        # Draw tracks per mobject
        for row, mob in enumerate(self.doc.mobjects):
            y = TRACK_HEIGHT + row * TRACK_HEIGHT
            # Alternate row background
            bg = QColor(34, 36, 44) if row % 2 == 0 else QColor(30, 32, 40)
            painter.fillRect(0, y, w, TRACK_HEIGHT, bg)

            # Header label
            painter.setPen(QPen(QColor(180, 185, 200)))
            painter.drawText(4, y + 18, mob.name[:16])
            # Separator line
            painter.setPen(QPen(QColor(50, 55, 65)))
            painter.drawLine(HEADER_WIDTH, y, HEADER_WIDTH, y + TRACK_HEIGHT)

            # Animation blocks for this mobject
            for anim in self.doc.animations:
                if anim.target_id != mob.id:
                    continue
                ax = HEADER_WIDTH + int(anim.start_time * PIXELS_PER_SEC)
                aw = max(4, int(anim.duration * PIXELS_PER_SEC))
                ay = y + 3
                ah = TRACK_HEIGHT - 6
                color = ANIM_COLORS.get(anim.type, QColor(120, 120, 120))
                if anim.id == self.selected_anim_id:
                    color = color.lighter(140)
                painter.setBrush(QBrush(color))
                painter.setPen(Qt.PenStyle.NoPen)
                painter.drawRoundedRect(ax, ay, aw, ah, 3, 3)
                # Label
                if aw > 20:
                    painter.setPen(QPen(QColor(240, 240, 240)))
                    painter.drawText(ax + 3, ay + 13, anim.type[:10])

        # Scrubber line
        sx = HEADER_WIDTH + int(self.current_time * PIXELS_PER_SEC)
        painter.setPen(QPen(QColor(255, 80, 80), 2))
        painter.drawLine(sx, 0, sx, h)
        # Scrubber head triangle
        painter.setBrush(QBrush(QColor(255, 80, 80)))
        painter.setPen(Qt.PenStyle.NoPen)
        size = 8
        triangle = QPolygon([
            QPoint(sx - size // 2, 0),
            QPoint(sx + size // 2, 0),
            QPoint(sx, size),
        ])
        painter.drawPolygon(triangle)

        painter.end()

    # ---- mouse -----------------------------------------------------------

    def mousePressEvent(self, event) -> None:
        x, y = int(event.position().x()), int(event.position().y())
        if x >= HEADER_WIDTH and y <= TRACK_HEIGHT:
            # Click on ruler → move scrubber
            self._dragging_scrubber = True
            self._move_scrubber(x)
            return

        # Click on an animation block
        hit = self._hit_animation(x, y)
        self.selected_anim_id = hit.id if hit else None
        self.animation_selected.emit(hit)
        self.update()

    def mouseMoveEvent(self, event) -> None:
        if self._dragging_scrubber:
            self._move_scrubber(int(event.position().x()))

    def mouseReleaseEvent(self, event) -> None:
        self._dragging_scrubber = False

    def _move_scrubber(self, x: int) -> None:
        t = max(0.0, (x - HEADER_WIDTH) / PIXELS_PER_SEC)
        self.current_time = t
        self.scrubber_moved.emit(t)
        self.update()

    def _hit_animation(self, x: int, y: int) -> AnimationEntry | None:
        row = (y - TRACK_HEIGHT) // TRACK_HEIGHT
        if row < 0 or row >= len(self.doc.mobjects):
            return None
        mob = self.doc.mobjects[row]
        for anim in self.doc.animations:
            if anim.target_id != mob.id:
                continue
            ax = HEADER_WIDTH + int(anim.start_time * PIXELS_PER_SEC)
            aw = max(4, int(anim.duration * PIXELS_PER_SEC))
            if ax <= x <= ax + aw:
                return anim
        return None

    def mouseDoubleClickEvent(self, event) -> None:
        x, y = int(event.position().x()), int(event.position().y())
        hit = self._hit_animation(x, y)
        if hit:
            self.selected_anim_id = hit.id
            self.animation_selected.emit(hit)
            self.update()


class TimelineWidget(QScrollArea):
    """Scrollable container wrapping _TimelineInner."""

    scrubber_moved = pyqtSignal(float)
    animation_selected = pyqtSignal(object)

    def __init__(self, doc: SceneDocument, parent=None) -> None:
        super().__init__(parent)
        self._inner = _TimelineInner(doc)
        self._inner.scrubber_moved.connect(self.scrubber_moved)
        self._inner.animation_selected.connect(self.animation_selected)
        self.setWidget(self._inner)
        self.setWidgetResizable(False)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAsNeeded)
        self.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAsNeeded)
        self.setMinimumHeight(TRACK_HEIGHT * 3 + 4)
        self.setMaximumHeight(TRACK_HEIGHT * 8)

    def refresh(self) -> None:
        self._inner._recompute_size()
        self._inner.update()

    def set_doc(self, doc: SceneDocument) -> None:
        self._inner.set_doc(doc)

    def set_time(self, t: float) -> None:
        self._inner.set_time(t)
