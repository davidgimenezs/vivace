"""SkiaCanvas: the central preview widget.

Renders the scene using Skia into a QImage and displays it via QPainter.
Handles mouse events for selection and drag-to-move.

Coordinate spaces:
  - Logical space: engine units (origin = center, +y up)
  - Skia space:    pixels at scene resolution (origin = top-left, +y down)
  - Widget space:  Qt widget pixels (may be smaller/larger than Skia space,
                   letter-boxed to preserve aspect ratio)
"""

from __future__ import annotations

import numpy as np
from PyQt6.QtCore import Qt, QPoint, QRect, QRectF, QTimer, pyqtSignal
from PyQt6.QtGui import QColor, QImage, QPainter, QPen, QBrush, QFont
from PyQt6.QtWidgets import QWidget

from engine.core.format import Format, get_format
from gui.models.document import SceneDocument, MobjectEntry

# Sentinel for "no selection"
_NONE = None


class SkiaCanvas(QWidget):
    """Live preview canvas.

    Signals:
        mobject_selected(str | None) — emitted when selection changes (id or None)
        mobject_moved(str, float, float) — emitted when a mobject is dragged
        place_requested(float, float) — emitted when in place-mode and user clicks
    """

    mobject_selected = pyqtSignal(object)   # str | None
    mobject_moved = pyqtSignal(str, float, float)
    place_requested = pyqtSignal(float, float)

    def __init__(self, doc: SceneDocument, parent=None) -> None:
        super().__init__(parent)
        self.doc = doc
        self.current_time: float = 0.0
        self.selected_id: str | None = None
        self.place_mode: bool = False

        self._drag_start_widget: QPoint | None = None
        self._drag_start_logical: tuple[float, float] | None = None
        self._dragging: bool = False

        # ---- preview cache ----
        # The scene is expensive to rebuild (CodeBlock tokenizes via Pygments),
        # so we cache the engine.Scene object and only rebuild when the
        # document structure changes. invalidate() bumps the cache key.
        self._cached_scene = None
        self._cache_dirty: bool = True

        # Persistent Skia surface, recreated only when widget size or format
        # aspect ratio changes.
        self._skia_surface = None
        self._skia_surface_size: tuple[int, int] = (0, 0)

        # Coalesce repaint requests during fast scrubbing/drag
        self._paint_timer = QTimer(self)
        self._paint_timer.setSingleShot(True)
        self._paint_timer.setInterval(0)  # next event-loop tick
        self._paint_timer.timeout.connect(self.update)
        self._paint_pending = False

        self.setMinimumSize(400, 225)
        self.setCursor(Qt.CursorShape.CrossCursor if self.place_mode else Qt.CursorShape.ArrowCursor)

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def refresh(self) -> None:
        """Schedule a repaint (coalesced)."""
        if not self._paint_timer.isActive():
            self._paint_timer.start()

    def invalidate(self) -> None:
        """Mark cached scene as stale; force rebuild on next paint."""
        self._cache_dirty = True
        self.refresh()

    def set_time(self, t: float) -> None:
        self.current_time = t
        self.refresh()

    def set_doc(self, doc: SceneDocument) -> None:
        self.doc = doc
        self.selected_id = None
        self.invalidate()

    def set_place_mode(self, active: bool) -> None:
        self.place_mode = active
        self.setCursor(
            Qt.CursorShape.CrossCursor if active else Qt.CursorShape.ArrowCursor
        )

    # ------------------------------------------------------------------
    # Coordinate transforms
    # ------------------------------------------------------------------

    def _scene_rect_in_widget(self) -> QRect:
        """The sub-rectangle of the widget that the scene is drawn into (letter-boxed)."""
        fmt = get_format(self.doc.format_name)
        ww, wh = self.width(), self.height()
        scene_ar = fmt.width / fmt.height
        widget_ar = ww / wh if wh > 0 else 1.0
        if widget_ar > scene_ar:
            h = wh
            w = int(h * scene_ar)
            x = (ww - w) // 2
            y = 0
        else:
            w = ww
            h = int(w / scene_ar)
            x = 0
            y = (wh - h) // 2
        return QRect(x, y, w, h)

    def _widget_to_logical(self, wx: int, wy: int) -> tuple[float, float]:
        """Convert Qt widget pixel → engine logical units."""
        fmt = get_format(self.doc.format_name)
        r = self._scene_rect_in_widget()
        if r.width() == 0 or r.height() == 0:
            return 0.0, 0.0
        # Normalised [0,1] within the scene rect
        nx = (wx - r.x()) / r.width()
        ny = (wy - r.y()) / r.height()
        # Map to logical space: x in [-lw/2, lw/2], y in [-4.5, 4.5]
        lx = (nx - 0.5) * fmt.logical_width
        ly = -(ny - 0.5) * fmt.logical_height
        return lx, ly

    def _logical_to_widget(self, lx: float, ly: float) -> tuple[int, int]:
        fmt = get_format(self.doc.format_name)
        r = self._scene_rect_in_widget()
        nx = lx / fmt.logical_width + 0.5
        ny = -ly / fmt.logical_height + 0.5
        wx = r.x() + nx * r.width()
        wy = r.y() + ny * r.height()
        return int(wx), int(wy)

    # ------------------------------------------------------------------
    # Paint
    # ------------------------------------------------------------------

    def paintEvent(self, event) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)

        # Background fill of full widget (frames the scene rect)
        painter.fillRect(self.rect(), QColor(40, 42, 50))

        r = self._scene_rect_in_widget()

        # Skia render fills the scene rect (includes its own background)
        rendered = False
        try:
            qimg = self._render_skia(r.width(), r.height())
            if qimg is not None:
                painter.drawImage(r, qimg)
                rendered = True
        except Exception as exc:
            import traceback
            traceback.print_exc()

        if not rendered:
            # Fallback: scene background + placeholder dots
            bg = self.doc.background_color
            painter.fillRect(r, QColor(bg[0], bg[1], bg[2]))
            self._paint_fallback(painter, r)

        # Subtle border around the scene rect
        painter.setPen(QPen(QColor(90, 95, 110), 1))
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawRect(r)

        # Selection highlight
        if self.selected_id:
            self._paint_selection(painter, r)

        painter.end()

    def _render_skia(self, w: int, h: int) -> QImage | None:
        """Render the scene at widget resolution using a cached scene + surface."""
        if w <= 0 or h <= 0:
            return None

        import skia
        from gui.models.preview import build_scene

        fmt = get_format(self.doc.format_name)

        # Build a preview-sized format with the same aspect ratio so the camera
        # rasterises directly to widget pixels (no expensive 1080p->widget downscale).
        preview_fmt = Format(
            name=f"_preview_{w}x{h}",
            width=w,
            height=h,
            fps=fmt.fps,
        )

        # Build (or reuse) the scene
        if self._cache_dirty or self._cached_scene is None:
            self._cached_scene = build_scene(self.doc)
            self._cached_scene.build()
            self._cache_dirty = False
        scene = self._cached_scene

        # Swap camera/format to the preview resolution every frame (cheap)
        from engine.core.camera import Camera
        scene.format = preview_fmt
        scene.camera = Camera(preview_fmt)

        scene.state_at(self.current_time)

        # Reuse Skia surface if size matches
        if self._skia_surface is None or self._skia_surface_size != (w, h):
            self._skia_surface = skia.Surface(w, h)
            self._skia_surface_size = (w, h)
        surface = self._skia_surface

        bg = self.doc.background_color
        with surface as canvas:
            canvas.clear(skia.Color(int(bg[0]), int(bg[1]), int(bg[2])))
            scene.draw(canvas)

        image = surface.makeImageSnapshot()
        # Force RGBA (Skia native is BGRA on Windows)
        arr = image.toarray(colorType=skia.ColorType.kRGBA_8888_ColorType)
        raw = arr.tobytes()

        return QImage(raw, w, h, w * 4, QImage.Format.Format_RGBA8888).copy()

    def _paint_fallback(self, painter: QPainter, r: QRect) -> None:
        """Draw simple colored boxes for each mobject (no Skia needed)."""
        fmt = get_format(self.doc.format_name)
        painter.setPen(QPen(QColor(100, 100, 100), 1, Qt.PenStyle.DashLine))
        painter.drawRect(r)

        for entry in self.doc.mobjects:
            pos = entry.props.get("position", [0.0, 0.0])
            wx, wy = self._logical_to_widget(pos[0], pos[1])
            color = QColor(80, 120, 200)
            if entry.id == self.selected_id:
                color = QColor(255, 180, 50)
            painter.setBrush(QBrush(color))
            painter.setPen(Qt.PenStyle.NoPen)
            painter.drawEllipse(wx - 6, wy - 6, 12, 12)
            painter.setPen(QPen(QColor(220, 220, 220)))
            painter.setFont(QFont("Segoe UI", 8))
            painter.drawText(wx + 10, wy + 4, entry.name)

    def _paint_grid(self, painter: QPainter, r: QRect) -> None:
        """Draw a faint logical-space grid."""
        fmt = get_format(self.doc.format_name)
        pen = QPen(QColor(60, 65, 75), 1, Qt.PenStyle.SolidLine)
        painter.setPen(pen)

        # Draw vertical lines every 1 logical unit
        step = 1.0
        lw = fmt.logical_width
        lh = fmt.logical_height
        x = -lw / 2
        while x <= lw / 2 + 0.001:
            wx, _ = self._logical_to_widget(x, 0)
            painter.drawLine(wx, r.y(), wx, r.y() + r.height())
            x += step

        y = -lh / 2
        while y <= lh / 2 + 0.001:
            _, wy = self._logical_to_widget(0, y)
            painter.drawLine(r.x(), wy, r.x() + r.width(), wy)
            y += step

        # Center cross
        cx_pen = QPen(QColor(100, 100, 120), 1, Qt.PenStyle.DashLine)
        painter.setPen(cx_pen)
        cx, cy = self._logical_to_widget(0, 0)
        painter.drawLine(cx, r.y(), cx, r.y() + r.height())
        painter.drawLine(r.x(), cy, r.x() + r.width(), cy)

        # Scene border
        painter.setPen(QPen(QColor(90, 95, 110), 2))
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawRect(r)

    def _paint_selection(self, painter: QPainter, r: QRect) -> None:
        """Draw a selection ring around the selected mobject's logical position."""
        entry = self.doc.get_mobject(self.selected_id)
        if entry is None:
            return
        pos = entry.props.get("position", [0.0, 0.0])
        wx, wy = self._logical_to_widget(pos[0], pos[1])
        pen = QPen(QColor(255, 180, 50), 2, Qt.PenStyle.SolidLine)
        painter.setPen(pen)
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawEllipse(wx - 10, wy - 10, 20, 20)

    # ------------------------------------------------------------------
    # Mouse events
    # ------------------------------------------------------------------

    def mousePressEvent(self, event) -> None:
        wx, wy = event.position().x(), event.position().y()

        if self.place_mode:
            lx, ly = self._widget_to_logical(int(wx), int(wy))
            self.place_requested.emit(lx, ly)
            return

        # Hit test: find mobject closest to click
        hit = self._hit_test(int(wx), int(wy))
        if hit != self.selected_id:
            self.selected_id = hit
            self.mobject_selected.emit(hit)
            self.update()

        if hit is not None:
            self._drag_start_widget = QPoint(int(wx), int(wy))
            lx, ly = self._widget_to_logical(int(wx), int(wy))
            self._drag_start_logical = (lx, ly)
            self._dragging = False

    def mouseMoveEvent(self, event) -> None:
        if self.selected_id is None or self._drag_start_widget is None:
            return
        wx, wy = int(event.position().x()), int(event.position().y())
        dx = wx - self._drag_start_widget.x()
        dy = wy - self._drag_start_widget.y()
        if abs(dx) > 3 or abs(dy) > 3:
            self._dragging = True

        if self._dragging:
            lx, ly = self._widget_to_logical(wx, wy)
            entry = self.doc.get_mobject(self.selected_id)
            if entry:
                entry.props["position"] = [round(lx, 3), round(ly, 3)]
                # Patch the cached scene's mobject directly to avoid a full
                # rebuild (CodeBlock tokenization etc.) on every drag tick.
                if (self._cached_scene is not None
                        and hasattr(self._cached_scene, "_mob_map")):
                    mob = self._cached_scene._mob_map.get(self.selected_id)
                    if mob is not None:
                        mob.move_to(float(lx), float(ly))
                self.mobject_moved.emit(self.selected_id, lx, ly)
                self.refresh()

    def mouseReleaseEvent(self, event) -> None:
        self._drag_start_widget = None
        self._drag_start_logical = None
        self._dragging = False

    def _hit_test(self, wx: int, wy: int) -> str | None:
        """Return id of mobject whose position is within a grab radius of (wx, wy)."""
        GRAB_RADIUS = 24  # pixels in widget space
        best_id = None
        best_dist = float("inf")
        for entry in self.doc.mobjects:
            pos = entry.props.get("position", [0.0, 0.0])
            mx, my = self._logical_to_widget(pos[0], pos[1])
            dist = ((wx - mx) ** 2 + (wy - my) ** 2) ** 0.5
            if dist < GRAB_RADIUS and dist < best_dist:
                best_dist = dist
                best_id = entry.id
        return best_id
