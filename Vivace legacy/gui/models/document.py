"""SceneDocument: serializable data model for the visual editor.

This is independent of the engine's Scene class (which is code-first).
The GUI manipulates SceneDocument; build_scene() in preview.py converts it
to a real engine Scene for Skia rendering.
"""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


# ---------------------------------------------------------------------------
# Supported mobject types (maps to engine constructors)
# ---------------------------------------------------------------------------

MOBJECT_TYPES = [
    "Text",
    "Rectangle",
    "Circle",
    "RoundedRectangle",
    "Arrow",
    "CodeBlock",
    "Variable",
]

# Default props for each mobject type when first placed on canvas
MOBJECT_DEFAULTS: dict[str, dict[str, Any]] = {
    "Text": {
        "text": "Hello",
        "size": 0.5,
        "color": [235, 235, 235],
        "bold": False,
        "italic": False,
        "position": [0.0, 0.0],
        "opacity": 1.0,
    },
    "Rectangle": {
        "width": 2.0,
        "height": 1.0,
        "fill_color": None,
        "stroke_color": [235, 235, 235],
        "stroke_width": 0.04,
        "position": [0.0, 0.0],
        "opacity": 1.0,
    },
    "Circle": {
        "radius": 0.5,
        "fill_color": None,
        "stroke_color": [235, 235, 235],
        "stroke_width": 0.04,
        "position": [0.0, 0.0],
        "opacity": 1.0,
    },
    "RoundedRectangle": {
        "width": 2.0,
        "height": 1.0,
        "corner_radius": 0.1,
        "fill_color": None,
        "stroke_color": [235, 235, 235],
        "stroke_width": 0.04,
        "position": [0.0, 0.0],
        "opacity": 1.0,
    },
    "Arrow": {
        "start": [-1.0, 0.0],
        "end": [1.0, 0.0],
        "color": [235, 235, 235],
        "stroke_width": 0.05,
        "head_size": 0.25,
        "position": [0.0, 0.0],
        "opacity": 1.0,
    },
    "CodeBlock": {
        "code": 'x = 5\ny = x + 2\nprint(y)',
        "language": "python",
        "font_size": 0.35,
        "line_height": 0.5,
        "position": [0.0, 0.0],
        "opacity": 1.0,
    },
    "Variable": {
        "name": "x",
        "value": None,
        "box_width": 1.6,
        "box_height": 0.8,
        "position": [0.0, 0.0],
        "opacity": 1.0,
    },
}

# ---------------------------------------------------------------------------
# Supported animation types (maps to engine constructors)
# ---------------------------------------------------------------------------

ANIMATION_TYPES = [
    "FadeIn",
    "FadeOut",
    "Move",
    "Scale",
    "Rotate",
    "WriteCode",
    "HighlightLine",
    "HighlightToken",
    "Assign",
]

# Which animation types are valid for which mobject types
ANIMATION_FOR_MOBJECT: dict[str, list[str]] = {
    "Text":            ["FadeIn", "FadeOut", "Move", "Scale", "Rotate"],
    "Rectangle":       ["FadeIn", "FadeOut", "Move", "Scale", "Rotate"],
    "Circle":          ["FadeIn", "FadeOut", "Move", "Scale", "Rotate"],
    "RoundedRectangle":["FadeIn", "FadeOut", "Move", "Scale", "Rotate"],
    "Arrow":           ["FadeIn", "FadeOut", "Move"],
    "CodeBlock":       ["FadeIn", "FadeOut", "Move", "WriteCode", "HighlightLine", "HighlightToken"],
    "Variable":        ["FadeIn", "FadeOut", "Move", "Assign"],
}

ANIMATION_DEFAULTS: dict[str, dict[str, Any]] = {
    "FadeIn":         {"duration": 1.0, "easing": "ease_in_out"},
    "FadeOut":        {"duration": 1.0, "easing": "ease_in_out"},
    "Move":           {"duration": 1.0, "easing": "ease_in_out", "to": [1.0, 0.0]},
    "Scale":          {"duration": 1.0, "easing": "ease_in_out", "factor": 1.5},
    "Rotate":         {"duration": 1.0, "easing": "ease_in_out", "angle": 3.14159},
    "WriteCode":      {"duration": 2.0},
    "HighlightLine":  {"duration": 0.8, "line_index": 0, "dim_opacity": 0.3},
    "HighlightToken": {"duration": 0.6, "token_text": "", "color": [255, 215, 100]},
    "Assign":         {"duration": 0.8, "value": 0},
}

EASING_OPTIONS = [
    "linear",
    "ease_in",
    "ease_out",
    "ease_in_out",
    "ease_in_cubic",
    "ease_out_cubic",
    "ease_in_out_cubic",
    "bounce",
    "spring",
]

# ---------------------------------------------------------------------------
# Data classes
# ---------------------------------------------------------------------------

@dataclass
class MobjectEntry:
    id: str
    type: str                     # one of MOBJECT_TYPES
    name: str                     # display label in hierarchy
    props: dict[str, Any]         # matches MOBJECT_DEFAULTS[type]
    children: list[str] = field(default_factory=list)  # child MobjectEntry ids

    @staticmethod
    def create(mtype: str, name: str | None = None) -> "MobjectEntry":
        import copy
        mid = str(uuid.uuid4())[:8]
        label = name or f"{mtype}_{mid}"
        return MobjectEntry(
            id=mid,
            type=mtype,
            name=label,
            props=copy.deepcopy(MOBJECT_DEFAULTS[mtype]),
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "type": self.type,
            "name": self.name,
            "props": self.props,
            "children": self.children,
        }

    @staticmethod
    def from_dict(d: dict) -> "MobjectEntry":
        return MobjectEntry(
            id=d["id"],
            type=d["type"],
            name=d["name"],
            props=d["props"],
            children=d.get("children", []),
        )


@dataclass
class AnimationEntry:
    id: str
    type: str                     # one of ANIMATION_TYPES
    target_id: str                # id of the MobjectEntry being animated
    start_time: float             # seconds from scene start
    duration: float
    props: dict[str, Any]         # extra params (to, factor, line_index, …)

    @staticmethod
    def create(
        atype: str,
        target_id: str,
        start_time: float,
    ) -> "AnimationEntry":
        import copy
        aid = str(uuid.uuid4())[:8]
        defaults = copy.deepcopy(ANIMATION_DEFAULTS[atype])
        duration = defaults.pop("duration", 1.0)
        return AnimationEntry(
            id=aid,
            type=atype,
            target_id=target_id,
            start_time=start_time,
            duration=duration,
            props=defaults,
        )

    @property
    def end_time(self) -> float:
        return self.start_time + self.duration

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "type": self.type,
            "target_id": self.target_id,
            "start_time": self.start_time,
            "duration": self.duration,
            "props": self.props,
        }

    @staticmethod
    def from_dict(d: dict) -> "AnimationEntry":
        return AnimationEntry(
            id=d["id"],
            type=d["type"],
            target_id=d["target_id"],
            start_time=d["start_time"],
            duration=d["duration"],
            props=d.get("props", {}),
        )


@dataclass
class SceneDocument:
    name: str = "Untitled"
    format_name: str = "youtube_hd"
    background_color: list[int] = field(default_factory=lambda: [16, 18, 22])
    mobjects: list[MobjectEntry] = field(default_factory=list)
    animations: list[AnimationEntry] = field(default_factory=list)

    # ---- mobject helpers -------------------------------------------------

    def add_mobject(self, arg: "str | MobjectEntry", name: str | None = None) -> MobjectEntry:
        """Add a mobject. Accepts either a type-name string or a pre-built MobjectEntry."""
        if isinstance(arg, MobjectEntry):
            entry = arg
        else:
            entry = MobjectEntry.create(arg, name)
        self.mobjects.append(entry)
        return entry

    def remove_mobject(self, mid: str) -> None:
        self.mobjects = [m for m in self.mobjects if m.id != mid]
        self.animations = [a for a in self.animations if a.target_id != mid]

    def get_mobject(self, mid: str) -> MobjectEntry | None:
        return next((m for m in self.mobjects if m.id == mid), None)

    # ---- animation helpers -----------------------------------------------

    def add_animation(
        self, arg: "str | AnimationEntry", target_id: str | None = None, start_time: float = 0.0
    ) -> AnimationEntry:
        """Add an animation. Accepts either a type string or a pre-built AnimationEntry."""
        if isinstance(arg, AnimationEntry):
            entry = arg
        else:
            if target_id is None:
                raise ValueError("target_id required when creating animation by type name")
            entry = AnimationEntry.create(arg, target_id, start_time)
        self.animations.append(entry)
        self.animations.sort(key=lambda a: a.start_time)
        return entry

    def remove_animation(self, aid: str) -> None:
        self.animations = [a for a in self.animations if a.id != aid]

    def get_animation(self, aid: str) -> AnimationEntry | None:
        return next((a for a in self.animations if a.id == aid), None)

    @property
    def total_duration(self) -> float:
        if not self.animations:
            return 5.0
        return max(a.end_time for a in self.animations) + 0.5

    # ---- serialization ---------------------------------------------------

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "format_name": self.format_name,
            "background_color": self.background_color,
            "mobjects": [m.to_dict() for m in self.mobjects],
            "animations": [a.to_dict() for a in self.animations],
        }

    @staticmethod
    def from_dict(d: dict) -> "SceneDocument":
        doc = SceneDocument(
            name=d.get("name", "Untitled"),
            format_name=d.get("format_name", "youtube_hd"),
            background_color=d.get("background_color", [16, 18, 22]),
        )
        doc.mobjects = [MobjectEntry.from_dict(m) for m in d.get("mobjects", [])]
        doc.animations = [AnimationEntry.from_dict(a) for a in d.get("animations", [])]
        return doc

    def save(self, path: str | Path) -> None:
        Path(path).write_text(json.dumps(self.to_dict(), indent=2), encoding="utf-8")

    @staticmethod
    def load(path: str | Path) -> "SceneDocument":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return SceneDocument.from_dict(data)
