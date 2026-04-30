"""Renderer: drives a scene to frames and pipes them to FFmpeg for encoding."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import TYPE_CHECKING

from engine.core.format import Format
from engine.core.scene import Scene

if TYPE_CHECKING:
    pass


class Renderer:
    """Renders a Scene to a video file using Skia + FFmpeg."""

    def __init__(
        self,
        scene: Scene,
        output_path: str | Path,
        format: Format | None = None,
        *,
        quality: str = "high",
    ) -> None:
        self.scene = scene
        if format is not None:
            # Rebuild scene with the new format so layout hooks react.
            self.scene.format = format
            self.scene.camera = type(self.scene.camera)(format)
        self.format = self.scene.format
        self.output_path = Path(output_path)
        self.quality = quality

    # --- pipeline ----------------------------------------------------------

    def render(self) -> Path:
        """Render the full scene to an MP4 file. Returns the output path."""
        import skia  # imported here so the module is importable without skia for tests

        self.scene.build()
        total = self.scene.total_duration
        if total <= 0:
            raise ValueError("Scene has zero duration; add at least one play() or wait().")

        self.output_path.parent.mkdir(parents=True, exist_ok=True)

        width, height, fps = self.format.width, self.format.height, self.format.fps
        total_frames = max(1, int(round(total * fps)))

        ffmpeg = self._spawn_ffmpeg()
        assert ffmpeg.stdin is not None

        surface = skia.Surface(width, height)
        bg_r, bg_g, bg_b = self.scene.background_color
        bg_color = skia.Color(bg_r, bg_g, bg_b)

        try:
            for frame_idx in range(total_frames):
                t = frame_idx / fps
                self.scene.state_at(t)

                with surface as canvas:
                    canvas.clear(bg_color)
                    self.scene.draw(canvas)

                image = surface.makeImageSnapshot()
                pixels = image.tobytes()  # RGBA8888
                ffmpeg.stdin.write(pixels)
            ffmpeg.stdin.close()
            ffmpeg.wait()
        except BrokenPipeError:
            ffmpeg.kill()
            raise
        finally:
            if ffmpeg.stdin and not ffmpeg.stdin.closed:
                ffmpeg.stdin.close()

        if ffmpeg.returncode != 0:
            raise RuntimeError(f"FFmpeg failed with code {ffmpeg.returncode}")

        return self.output_path

    def _spawn_ffmpeg(self) -> subprocess.Popen:
        """Start FFmpeg reading raw RGBA frames on stdin."""
        crf = {"low": "28", "medium": "23", "high": "18"}.get(self.quality, "18")
        cmd = [
            "ffmpeg",
            "-y",
            "-f", "rawvideo",
            "-vcodec", "rawvideo",
            "-s", f"{self.format.width}x{self.format.height}",
            "-pix_fmt", "rgba",
            "-r", str(self.format.fps),
            "-i", "-",
            "-an",
            "-vcodec", "libx264",
            "-pix_fmt", "yuv420p",
            "-crf", crf,
            "-preset", "medium",
            str(self.output_path),
        ]
        return subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
