"""Animate the tiny C program that doubles a variable.

Source: scenes/c_double/program.c

    int x = 7;
    x = x * 2;
    printf("%d\\n", x);
"""

from pathlib import Path

from engine import Scene
from engine.animations import (
    Assign,
    FadeIn,
    FadeOut,
    HighlightLine,
    Move,
    WriteCode,
)
from engine.primitives import CodeBlock, Text
from engine.semantic import Variable


SOURCE = (Path(__file__).parent / "program.c").read_text(encoding="utf-8")


class DoubleScene(Scene):
    """Walks through the C program line-by-line and animates x doubling."""

    def construct(self) -> None:
        # --- title --------------------------------------------------------
        title = Text("Doubling a number in C", size=0.55, color=(255, 255, 255), bold=True)
        subtitle = Text("int x = 7;  →  x = x * 2;", size=0.3, color=(150, 200, 255))

        if self.format.is_vertical:
            title.move_to(0, 7.0)
            subtitle.move_to(0, 6.3)
            code_pos = (0, 3.0)
            var_pos_y = -1.5
            result_pos = (0, -5.5)
        else:
            title.move_to(0, 3.6)
            subtitle.move_to(0, 3.0)
            code_pos = (-4.2, 0.8)
            var_pos_y = 0.0
            result_pos = (3.5, -2.0)

        # --- code block ---------------------------------------------------
        code = CodeBlock(SOURCE, language="c", font_size=0.36, line_height=0.55)
        code.move_to(*code_pos)

        # --- variable visualization --------------------------------------
        if self.format.is_vertical:
            x_var = Variable("x", value=None, box_width=2.0).move_to(0, var_pos_y)
        else:
            x_var = Variable("x", value=None, box_width=1.8).move_to(3.2, var_pos_y)

        # --- result text (for printf) ------------------------------------
        result = Text("output: 14", size=0.45, color=(152, 195, 121), bold=True)
        result.move_to(*result_pos)
        result.opacity = 0.0

        self.add(title, subtitle, code, x_var, result)

        # --- animation timeline -----------------------------------------
        self.play(FadeIn(title, duration=0.5))
        self.play(FadeIn(subtitle, duration=0.4))
        self.play(WriteCode(code, duration=2.0))
        self.wait(0.3)

        # Line index mapping (0-based) of the CodeBlock:
        #   0: /* tiny C program: double a number */
        #   1: #include <stdio.h>
        #   2: (blank)
        #   3: int main(void) {
        #   4:     int x = 7;
        #   5:     x = x * 2;
        #   6:     printf("%d\n", x);
        #   7:     return 0;
        #   8: }

        # 1) declaration: int x = 7
        self.play(HighlightLine(code, line_index=4, duration=0.8))
        self.play(FadeIn(x_var, duration=0.5))
        self.play(Assign(x_var, 7, duration=0.8))
        self.wait(0.4)

        # 2) multiplication: x = x * 2  (7 → 14)
        self.play(HighlightLine(code, line_index=5, duration=0.8))
        self.play(Assign(x_var, 14, duration=1.0))
        self.wait(0.4)

        # 3) print result
        self.play(HighlightLine(code, line_index=6, duration=0.8))
        self.play(FadeIn(result, duration=0.6))
        self.wait(1.0)

        # 4) outro
        self.play(FadeOut(subtitle, duration=0.4))
