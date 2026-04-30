"""Code-specific animations: WriteCode (typing effect), HighlightLine, HighlightToken."""

from __future__ import annotations

from engine.core.animation import Animation, Easing
from engine.primitives.code_block import CodeBlock


class WriteCode(Animation):
    """Typing effect: tokens appear one at a time in source order."""

    def __init__(self, code_block: CodeBlock, duration: float = 2.0) -> None:
        super().__init__(code_block, duration, easing=Easing.linear)
        self.code_block = code_block
        self._tokens = code_block.all_tokens()

    def begin(self) -> None:
        super().begin()
        for tok in self._tokens:
            tok.text_mobject.opacity = 0.0

    def interpolate(self, alpha: float) -> None:
        n = len(self._tokens)
        if n == 0:
            return
        visible_count = alpha * n
        for i, tok in enumerate(self._tokens):
            if i + 1 <= visible_count:
                tok.text_mobject.opacity = 1.0
            elif i < visible_count:
                # Fade the currently-appearing token.
                tok.text_mobject.opacity = visible_count - i
            else:
                tok.text_mobject.opacity = 0.0


class HighlightToken(Animation):
    """Briefly brighten a specific token's background/color."""

    def __init__(
        self,
        code_block: CodeBlock,
        token_text: str,
        *,
        color: tuple[int, int, int] = (255, 215, 100),
        duration: float = 0.6,
    ) -> None:
        super().__init__(code_block, duration, easing=Easing.ease_in_out)
        tok = code_block.find_token(token_text)
        if tok is None:
            raise ValueError(f"No token with text {token_text!r} in code block")
        self._token = tok
        self._highlight_color = color
        self._original_color: tuple[int, int, int] | None = None

    def begin(self) -> None:
        super().begin()
        self._original_color = self._token.text_mobject.color

    def interpolate(self, alpha: float) -> None:
        assert self._original_color is not None
        # Ping-pong: 0 -> 1 at midpoint -> 0.
        phase = 1 - abs(alpha * 2 - 1)
        o = self._original_color
        h = self._highlight_color
        mixed = tuple(int(o[i] + (h[i] - o[i]) * phase) for i in range(3))
        self._token.text_mobject.color = mixed  # type: ignore[assignment]


class HighlightLine(Animation):
    """Dim all lines except the target for the duration."""

    def __init__(
        self,
        code_block: CodeBlock,
        line_index: int,
        *,
        dim_opacity: float = 0.3,
        duration: float = 0.8,
    ) -> None:
        super().__init__(code_block, duration, easing=Easing.ease_in_out)
        self.code_block = code_block
        self.line_index = line_index
        self.dim_opacity = dim_opacity
        self._originals: dict[int, float] = {}

    def begin(self) -> None:
        super().begin()
        for line in self.code_block.lines:
            for tok in line.tokens:
                self._originals[id(tok.text_mobject)] = tok.text_mobject.opacity

    def interpolate(self, alpha: float) -> None:
        # Ease into dim state and ease back out.
        phase = 1 - abs(alpha * 2 - 1)
        for line in self.code_block.lines:
            target_dim = 1.0 if line.index == self.line_index else self.dim_opacity
            for tok in line.tokens:
                base = self._originals.get(id(tok.text_mobject), 1.0)
                tok.text_mobject.opacity = base + (target_dim - base) * phase
