"""Command-line interface: `animate render <scene>` and `animate formats`."""

from __future__ import annotations

import importlib.util
import inspect
import sys
from pathlib import Path

import typer
from rich.console import Console
from rich.table import Table

from engine.core.format import FORMATS, get_format
from engine.core.renderer import Renderer
from engine.core.scene import Scene

app = typer.Typer(help="Animation Engine CLI")
console = Console()


def _load_scene(target: str) -> type[Scene]:
    """Load a Scene subclass from 'path/to/file.py:ClassName' syntax."""
    if ":" not in target:
        raise typer.BadParameter(
            "Target must be in the form 'path/to/file.py:SceneClass'"
        )
    path_str, class_name = target.rsplit(":", 1)
    path = Path(path_str).resolve()
    if not path.exists():
        raise typer.BadParameter(f"Scene file not found: {path}")

    spec = importlib.util.spec_from_file_location(path.stem, path)
    if spec is None or spec.loader is None:
        raise typer.BadParameter(f"Could not load module from {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)

    cls = getattr(module, class_name, None)
    if cls is None or not inspect.isclass(cls) or not issubclass(cls, Scene):
        raise typer.BadParameter(
            f"{class_name!r} is not a Scene subclass in {path}"
        )
    return cls


@app.command()
def render(
    target: str = typer.Argument(
        ..., help="Scene target in the form 'path/to/file.py:SceneClass'"
    ),
    format: str = typer.Option("youtube_hd", "--format", "-f", help="Output format name"),
    quality: str = typer.Option("high", "--quality", "-q", help="low | medium | high"),
    output_dir: Path = typer.Option(Path("output"), "--output-dir", "-o"),
) -> None:
    """Render a scene to a video file."""
    scene_cls = _load_scene(target)
    fmt = get_format(format)
    scene = scene_cls(format=fmt)

    output_path = output_dir / f"{scene_cls.__name__}_{fmt.name}.mp4"
    console.print(
        f"[bold cyan]Rendering[/] {scene_cls.__name__} "
        f"[dim]({fmt.width}x{fmt.height}@{fmt.fps}fps)[/] -> {output_path}"
    )

    renderer = Renderer(scene, output_path, format=fmt, quality=quality)
    result = renderer.render()
    console.print(f"[green]OK[/] Wrote {result}")


@app.command()
def formats() -> None:
    """List available output formats."""
    table = Table(title="Available Formats")
    table.add_column("Name", style="cyan")
    table.add_column("Resolution")
    table.add_column("FPS")
    table.add_column("Ratio")
    for name, fmt in FORMATS.items():
        ratio = f"{fmt.width}:{fmt.height}"
        table.add_row(name, f"{fmt.width}x{fmt.height}", str(fmt.fps), ratio)
    console.print(table)


if __name__ == "__main__":
    app()
