"""CodeBlock: a syntax-highlighted, token-aware text block.

Uses Pygments for tokenization. Each token is rendered as an individual
Text mobject so animations can target single tokens or lines.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import numpy as np

from engine.core.mobject import Mobject
from engine.primitives.text import DEFAULT_MONO_FONT, Text

if TYPE_CHECKING:
    import skia

    from engine.core.camera import Camera


# One Dark-ish palette keyed by token type name.
_TOKEN_COLORS: dict[str, tuple[int, int, int]] = {
    "Keyword": (198, 120, 221),
    "Name.Function": (97, 175, 239),
    "Name.Class": (229, 192, 123),
    "Name.Builtin": (86, 182, 194),
    "Name": (224, 226, 228),
    "String": (152, 195, 121),
    "Number": (209, 154, 102),
    "Operator": (86, 182, 194),
    "Comment": (92, 99, 112),
    "Punctuation": (171, 178, 191),
}
_DEFAULT_COLOR = (235, 235, 235)


def _color_for_token(ttype) -> tuple[int, int, int]:
    """Walk a Pygments token type up to the root looking for a palette match."""
    current = ttype
    while current is not None:
        key = str(current).replace("Token.", "")
        if key in _TOKEN_COLORS:
            return _TOKEN_COLORS[key]
        current = current.parent
    return _DEFAULT_COLOR


@dataclass
class Token:
    """A single rendered token inside a CodeBlock."""

    text_mobject: Text
    line: int
    col: int
    raw: str


@dataclass
class Line:
    """A single line of code (collection of tokens)."""

    index: int
    tokens: list[Token] = field(default_factory=list)


class CodeBlock(Mobject):
    """Syntax-highlighted code block.

    Positioned by its top-left corner (so multi-line layout is intuitive).
    """

    def __init__(
        self,
        code: str,
        *,
        language: str = "python",
        font_size: float = 0.35,
        line_height: float = 0.5,
        char_width: float | None = None,
        font_family: str = DEFAULT_MONO_FONT,
    ) -> None:
        super().__init__()
        self.code = code
        self.language = language
        self.font_size = font_size
        self.line_height = line_height
        # Monospace: approximate char width from font size if not provided.
        self.char_width = char_width if char_width is not None else font_size * 0.6
        self.font_family = font_family

        self.lines: list[Line] = []
        self._tokenize_and_layout()

    def _tokenize_and_layout(self) -> None:
        from pygments import lex
        from pygments.lexers import get_lexer_by_name

        lexer = get_lexer_by_name(self.language, stripnl=False, stripall=False)
        tokens = list(lex(self.code, lexer))

        line_idx = 0
        col = 0
        current_line = Line(index=0)
        self.lines = [current_line]

        for ttype, value in tokens:
            color = _color_for_token(ttype)
            # Split on newlines so each line holds its own tokens.
            segments = value.split("\n")
            for i, segment in enumerate(segments):
                if segment:
                    tm = Text(
                        segment,
                        size=self.font_size,
                        color=color,
                        font_family=self.font_family,
                    )
                    # Anchor each token by its top-left for predictable layout,
                    # but Text is center-anchored, so offset by half token dims.
                    token_width = len(segment) * self.char_width
                    # Store logical offset (relative to block's top-left).
                    tm._code_offset = np.array([
                        col * self.char_width + token_width / 2,
                        -line_idx * self.line_height - self.line_height / 2,
                    ])
                    self.children.append(tm)
                    current_line.tokens.append(
                        Token(text_mobject=tm, line=line_idx, col=col, raw=segment)
                    )
                    col += len(segment)
                if i < len(segments) - 1:
                    line_idx += 1
                    col = 0
                    current_line = Line(index=line_idx)
                    self.lines.append(current_line)

    # --- layout ------------------------------------------------------------

    def draw(self, canvas: "skia.Canvas", camera: "Camera") -> None:
        if not self.visible or self.opacity <= 0:
            return
        # Propagate block-level position to each token mobject.
        for child in self.children:
            offset = getattr(child, "_code_offset", None)
            if offset is not None:
                child.position = self.position + offset
        for child in self.children:
            child.draw(canvas, camera)

    # --- queries -----------------------------------------------------------

    def line(self, index: int) -> Line:
        return self.lines[index]

    def all_tokens(self) -> list[Token]:
        return [t for line in self.lines for t in line.tokens]

    def find_token(self, needle: str) -> Token | None:
        """Return the first token whose raw text equals `needle`."""
        for tok in self.all_tokens():
            if tok.raw == needle:
                return tok
        return None
