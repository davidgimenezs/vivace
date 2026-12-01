"""Example scene: renders a code snippet + variable box + assignment animation."""

from engine import Scene
from engine.animations import Assign, FadeIn, HighlightLine, WriteCode
from engine.primitives import CodeBlock, Text
from engine.semantic import Variable


class HelloScene(Scene):
    """Minimal end-to-end demo.

    Renders identically in 16:9 and 9:16 because positions are in logical units.
    """

    def construct(self) -> None:
        title = Text("Animation Engine", size=0.7, color=(255, 255, 255), bold=True)
        title.move_to(0, 3.2)

        # Split content: code on one side (or top for vertical), variable on the other.
        if self.format.is_vertical:
            code_pos = (0, 1.2)
            var_pos = (0, -2.3)
        else:
            code_pos = (-3.5, 0.5)
            var_pos = (3.0, 0.0)

        code = CodeBlock(
            "x = 5\ny = x + 2\nprint(y)",
            language="python",
            font_size=0.42,
            line_height=0.6,
        )
        code.move_to(*code_pos)

        x = Variable("x", value=5).move_to(var_pos[0] - 1.1, var_pos[1])
        y = Variable("y").move_to(var_pos[0] + 1.1, var_pos[1])

        self.add(title, code, x, y)

        self.play(FadeIn(title, duration=0.6))
        self.play(WriteCode(code, duration=1.6))
        self.play(HighlightLine(code, line_index=0, duration=0.8))
        self.play(FadeIn(x), FadeIn(y), lag_ratio=0.5)
        self.play(HighlightLine(code, line_index=1, duration=0.8))
        self.play(Assign(y, 7, duration=0.9))
        self.wait(0.6)
