"""Preview bridge: converts SceneDocument → engine Scene for Skia rendering.

Called on every canvas refresh (cheap since no I/O — just Python object
construction).
"""

from __future__ import annotations

from typing import Any

from engine.core.format import get_format
from engine.core.scene import Scene
from engine.core.mobject import Mobject

from gui.models.document import SceneDocument, MobjectEntry, AnimationEntry


# ---------------------------------------------------------------------------
# Mobject instantiation
# ---------------------------------------------------------------------------

def _make_mobject(entry: MobjectEntry) -> Mobject:
    p = entry.props
    t = entry.type

    if t == "Text":
        from engine.primitives.text import Text
        m = Text(
            p.get("text", ""),
            size=p.get("size", 0.5),
            color=tuple(p.get("color", [235, 235, 235])),
            bold=p.get("bold", False),
            italic=p.get("italic", False),
        )
    elif t == "Rectangle":
        from engine.primitives.shape import Rectangle
        fc = p.get("fill_color")
        sc = p.get("stroke_color")
        m = Rectangle(
            width=p.get("width", 2.0),
            height=p.get("height", 1.0),
            fill_color=tuple(fc) if fc else None,
            stroke_color=tuple(sc) if sc else None,
            stroke_width=p.get("stroke_width", 0.04),
        )
    elif t == "Circle":
        from engine.primitives.shape import Circle
        fc = p.get("fill_color")
        sc = p.get("stroke_color")
        m = Circle(
            radius=p.get("radius", 0.5),
            fill_color=tuple(fc) if fc else None,
            stroke_color=tuple(sc) if sc else None,
            stroke_width=p.get("stroke_width", 0.04),
        )
    elif t == "RoundedRectangle":
        from engine.primitives.shape import RoundedRectangle
        fc = p.get("fill_color")
        sc = p.get("stroke_color")
        m = RoundedRectangle(
            width=p.get("width", 2.0),
            height=p.get("height", 1.0),
            corner_radius=p.get("corner_radius", 0.1),
            fill_color=tuple(fc) if fc else None,
            stroke_color=tuple(sc) if sc else None,
            stroke_width=p.get("stroke_width", 0.04),
        )
    elif t == "Arrow":
        from engine.primitives.arrow import Arrow
        m = Arrow(
            start=tuple(p.get("start", [-1.0, 0.0])),
            end=tuple(p.get("end", [1.0, 0.0])),
            color=tuple(p.get("color", [235, 235, 235])),
            stroke_width=p.get("stroke_width", 0.05),
            head_size=p.get("head_size", 0.25),
        )
    elif t == "CodeBlock":
        from engine.primitives.code_block import CodeBlock
        m = CodeBlock(
            p.get("code", ""),
            language=p.get("language", "python"),
            font_size=p.get("font_size", 0.35),
            line_height=p.get("line_height", 0.5),
        )
    elif t == "Variable":
        from engine.semantic.variable import Variable
        m = Variable(
            name=p.get("name", "x"),
            value=p.get("value"),
            box_width=p.get("box_width", 1.6),
            box_height=p.get("box_height", 0.8),
        )
    else:
        m = Mobject()

    pos = p.get("position", [0.0, 0.0])
    m.move_to(float(pos[0]), float(pos[1]))
    m.opacity = float(p.get("opacity", 1.0))
    return m


# ---------------------------------------------------------------------------
# Animation instantiation
# ---------------------------------------------------------------------------

def _make_animation(entry: AnimationEntry, mobject: Mobject, doc: SceneDocument):
    from engine.core.animation import Easing

    t = entry.type
    p = entry.props
    dur = entry.duration
    easing_name = p.get("easing", "ease_in_out")
    easing_fn = getattr(Easing, easing_name, Easing.ease_in_out)

    if t == "FadeIn":
        from engine.animations.fade import FadeIn
        return FadeIn(mobject, duration=dur, easing=easing_fn)
    elif t == "FadeOut":
        from engine.animations.fade import FadeOut
        return FadeOut(mobject, duration=dur, easing=easing_fn)
    elif t == "Move":
        from engine.animations.transform import Move
        to = p.get("to", [0.0, 0.0])
        return Move(mobject, to=(float(to[0]), float(to[1])), duration=dur, easing=easing_fn)
    elif t == "Scale":
        from engine.animations.transform import Scale
        return Scale(mobject, factor=float(p.get("factor", 1.5)), duration=dur, easing=easing_fn)
    elif t == "Rotate":
        from engine.animations.transform import Rotate
        return Rotate(mobject, angle=float(p.get("angle", 3.14159)), duration=dur, easing=easing_fn)
    elif t == "WriteCode":
        from engine.animations.write_code import WriteCode
        return WriteCode(mobject, duration=dur)
    elif t == "HighlightLine":
        from engine.animations.write_code import HighlightLine
        return HighlightLine(
            mobject,
            line_index=int(p.get("line_index", 0)),
            dim_opacity=float(p.get("dim_opacity", 0.3)),
            duration=dur,
        )
    elif t == "HighlightToken":
        from engine.animations.write_code import HighlightToken
        color = tuple(p.get("color", [255, 215, 100]))
        return HighlightToken(
            mobject,
            token_text=p.get("token_text", ""),
            color=color,
            duration=dur,
        )
    elif t == "Assign":
        from engine.animations.assign import Assign
        return Assign(mobject, value=p.get("value"), duration=dur)
    else:
        raise ValueError(f"Unknown animation type: {t!r}")


# ---------------------------------------------------------------------------
# Main bridge function
# ---------------------------------------------------------------------------

class _PreviewScene(Scene):
    """Dynamically constructed scene used only for preview rendering."""
    def construct(self) -> None:
        pass  # populated externally

    def state_at(self, time: float) -> None:
        """Override: handles arbitrary time scrubbing (forward AND back).

        Iterates timeline in order so later animations override earlier ones.
        Each animation has begin() called once (lazily on first encounter) so
        interpolate() always has a captured initial state to work from.
        """
        for start, anim in self._timeline:
            duration = getattr(anim, "duration", 0.0)
            end = start + duration

            # Lazy begin: once per animation, capture initial state
            if hasattr(anim, "_started") and not getattr(anim, "_started", False):
                if hasattr(anim, "begin"):
                    anim.begin()

            if time >= end:
                if hasattr(anim, "interpolate"):
                    easing = getattr(anim, "easing", lambda a: a)
                    anim.interpolate(easing(1.0))
            elif time >= start:
                if duration > 0 and hasattr(anim, "interpolate"):
                    alpha = max(0.0, min(1.0, (time - start) / duration))
                    easing = getattr(anim, "easing", lambda a: a)
                    anim.interpolate(easing(alpha))
            else:
                # time < start: animation hasn't begun yet visually -> initial state
                if hasattr(anim, "interpolate"):
                    easing = getattr(anim, "easing", lambda a: a)
                    anim.interpolate(easing(0.0))


def build_scene(doc: SceneDocument) -> Scene:
    """Convert a SceneDocument into a runnable engine Scene.

    The returned scene is ready to call .build() + .state_at(t) + .draw(canvas).
    """
    fmt = get_format(doc.format_name)
    bg = doc.background_color

    scene = _PreviewScene(format=fmt)
    scene.background_color = tuple(bg)  # type: ignore[assignment]

    # Build id → Mobject mapping
    mob_map: dict[str, Mobject] = {}
    for entry in doc.mobjects:
        m = _make_mobject(entry)
        mob_map[entry.id] = m
        scene.add(m)

    # Build timeline from sorted AnimationEntries.
    # We need to emit play() and wait() calls matching the absolute start times.
    animations_sorted = sorted(doc.animations, key=lambda a: a.start_time)
    cursor = 0.0

    for anim_entry in animations_sorted:
        mob = mob_map.get(anim_entry.target_id)
        if mob is None:
            continue
        try:
            anim = _make_animation(anim_entry, mob, doc)
        except Exception:
            continue

        gap = anim_entry.start_time - cursor
        if gap > 1e-6:
            scene._timeline.append((cursor, _wait_placeholder(gap)))
            cursor += gap

        scene._timeline.append((cursor, anim))
        cursor += anim_entry.duration

    scene._now = cursor
    scene._constructed = True
    scene._mob_map = mob_map  # type: ignore[attr-defined]
    return scene


class _WaitAnimation:
    """Placeholder for wait() gaps in the reconstructed timeline."""
    def __init__(self, duration: float) -> None:
        self.duration = duration

    def begin(self) -> None: pass
    def update(self, t: float) -> None: pass
    def finish(self) -> None: pass


def _wait_placeholder(duration: float) -> "_WaitAnimation":
    return _WaitAnimation(duration)
