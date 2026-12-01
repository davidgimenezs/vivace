// Rendering Layer: the backend-agnostic Renderer abstraction, DrawCommand
// types, and the Canvas 2D backend implementation.

// Projection: pure logical-unit -> pixel coordinate mapping (task 2.1).
export { logicalWidth, pixelsPerUnit, logicalToPixel, pixelToLogical } from "./projection";

// Backend-agnostic draw commands, in logical units. The Renderer interface
// (task 13.1) is built on top of these; primitives emit them via toDrawCommands.
export type { DrawCommand, DisplayList, TextAlign } from "./draw-command";

// Backend-agnostic Renderer abstraction (task 13.1). The scene engine depends
// only on these interfaces; the Canvas 2D backend (task 13.2) implements them.
export type { Renderer, RenderTarget } from "./renderer";

// Canvas 2D backend implementation (task 13.2): draws a DrawCommand display
// list onto an HTMLCanvasElement (preview) or OffscreenCanvas (export).
export { Canvas2DRenderer, rgbaToCss } from "./canvas2d-renderer";
export type { Canvas2DSurface } from "./canvas2d-renderer";
