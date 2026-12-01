// Export flow and result reporting (WebView side).
//
// This module drives a full video export end to end (task 17.4): it walks the
// Scene's frames, renders each one through the offscreen Renderer, streams the
// resulting RGBA bytes to the FFmpeg sidecar managed by the Rust core, and
// reports the outcome to the caller as a `Result`.
//
// Responsibilities (Requirements 11.5–11.8):
// - Compute the frame count from the active format's frame rate and the scene's
//   total duration (`frameCount(totalDuration, fps)`).
// - Reject a zero-duration scene with a localized "no content to export" error
//   BEFORE spawning FFmpeg, so the encoder is never started for an empty scene
//   (Req 11.7).
// - For each frame index `0..frameCount-1`, render `stateAt(i / fps)` (with the
//   final frame clamped to `totalDuration` so the query stays in range) and
//   stream the captured pixels to the encoder (Req 11.1).
// - On a clean encode, report the output file path (Req 11.5); on any failure
//   or early encoder termination, report a localized failure message and NO
//   path (Req 11.6, 11.8).
//
// The encoder IPC is reached through the small {@link EncoderClient} interface
// rather than calling `@tauri-apps/api` directly, so the export logic is
// unit-testable against a mock without a live Tauri/FFmpeg backend. The
// production wiring is provided by {@link createTauriEncoderClient}. See
// design.md "Encoding Pipeline".

import type { CameraState, LocalizedError, Result } from "@core/index";
import { err, localizedError, ok } from "@core/index";
import type { SceneEngine } from "@engine/index";
import type { Renderer } from "@render/index";
import { frameCount } from "./frame-count";

/** Container formats supported for export (Requirement 11.4). */
export type ExportContainer = "mp4" | "webm";

/**
 * Options the WebView passes to the Rust core to start an encode. Mirrors the
 * Rust `EncodeOptions` (camelCase) consumed by `encoder_start`.
 */
export interface EncoderStartOptions {
  container: ExportContainer;
  /** Frame width in pixels (active Output_Format resolution). */
  width: number;
  /** Frame height in pixels (active Output_Format resolution). */
  height: number;
  /** Frames per second (active Output_Format frame rate). */
  fps: number;
  /** Absolute path of the file FFmpeg writes. */
  outputPath: string;
}

/** The terminal success payload from `encoder_finish` (Rust `EncodeResult`). */
export interface EncoderFinishResult {
  outputPath: string;
}

/**
 * A thin, injectable wrapper over the three encoder IPC commands exposed by the
 * Rust core. Abstracting them behind this interface lets {@link exportScene} be
 * driven by a mock in tests, with no live Tauri backend.
 *
 * The methods correspond 1:1 to the Rust commands:
 * - {@link start} → `encoder_start` (spawns FFmpeg, returns a session id).
 * - {@link sendFrame} → `encoder_send_frame` (streams one RGBA frame to stdin).
 * - {@link finish} → `encoder_finish` (closes stdin, awaits exit, returns path).
 *
 * Any of them may reject with a {@link ShellError}-shaped value on failure.
 */
export interface EncoderClient {
  start(options: EncoderStartOptions): Promise<number>;
  sendFrame(sessionId: number, frame: Uint8Array): Promise<void>;
  finish(sessionId: number): Promise<EncoderFinishResult>;
}

/** Optional dependencies for {@link exportScene}, all with sensible defaults. */
export interface ExportDeps {
  /**
   * The encoder IPC client. Defaults to the Tauri-backed client
   * ({@link createTauriEncoderClient}); tests inject a mock.
   */
  encoder?: EncoderClient;
  /**
   * Camera state used to project frames during export. Defaults to the
   * identity camera (zoom 1.0, centered on the logical origin), matching the
   * default view.
   */
  camera?: CameraState;
}

/** The success payload reported by {@link exportScene} (Requirement 11.5). */
export interface ExportResult {
  /** The path the encoded video was written to. */
  outputPath: string;
}

/**
 * The structured error the Rust core rejects IPC calls with. Only `code` is
 * relied on for mapping; `message` carries diagnostic detail surfaced in the
 * localized failure message's `reason` param.
 */
interface ShellError {
  code: string;
  resource: string;
  message: string;
}

/** The default camera used for export when none is supplied (Req 10.4 view). */
const IDENTITY_CAMERA: CameraState = { zoom: 1.0, center: { x: 0, y: 0 } };

/**
 * Rust `ShellErrorCode`s (serialized snake_case) that indicate the encoder
 * terminated before completing — a broken stdin pipe mid-stream, or an
 * abnormal/early process exit. These map to the encoder-terminated message
 * (Requirement 11.8); every other failure maps to the generic export failure
 * (Requirement 11.6).
 */
const ENCODER_TERMINATION_CODES = new Set(["encoder_failed", "encoder_write_failed"]);

/** Whether `value` looks like a {@link ShellError} from the Rust core. */
function isShellError(value: unknown): value is ShellError {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof (value as { code: unknown }).code === "string"
  );
}

/**
 * Map a thrown/rejected IPC value to a localized export error carrying no
 * output path (Requirements 11.6, 11.8). Encoder-termination codes become the
 * encoder-terminated message; anything else becomes the generic export-failure
 * message with the underlying detail interpolated as `reason`.
 */
function toExportError(cause: unknown): LocalizedError {
  if (isShellError(cause)) {
    if (ENCODER_TERMINATION_CODES.has(cause.code)) {
      return localizedError("error.export.encoderTerminated");
    }
    return localizedError("error.export.failed", { reason: cause.message });
  }
  return localizedError("error.export.failed", {
    reason: cause instanceof Error ? cause.message : String(cause),
  });
}

/**
 * View a captured RGBA pixel buffer as a `Uint8Array` without copying, so it can
 * be handed to the encoder IPC as raw bytes.
 */
function asBytes(pixels: Uint8ClampedArray): Uint8Array {
  return new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
}

/**
 * Export a Scene to a video file, streaming rendered frames to the FFmpeg
 * sidecar and reporting the outcome (Requirements 11.5–11.8).
 *
 * Flow:
 * 1. Read the active format (its `fps`, `width`, `height`) and the scene's total
 *    duration; compute `frameCount(duration, fps)`.
 * 2. If the scene has no content to export — total duration `<= 0`, or a frame
 *    count of `0` — return a localized `error.export.noContent` WITHOUT starting
 *    the encoder (Req 11.7).
 * 3. Start the encoder for the chosen container/resolution/fps.
 * 4. For each frame index `i` in `0..frameCount-1`, render `stateAt(t)` where
 *    `t = min(i / fps, duration)` (the final frame is clamped so the query stays
 *    within `[0, duration]`), capture the frame's RGBA pixels, and stream them
 *    to the encoder (Req 11.1).
 * 5. Finish the encode. On success, return the output path (Req 11.5). On any
 *    failure or early termination, return a localized failure message and no
 *    path (Req 11.6, 11.8).
 *
 * No exception is thrown for an expected failure; every outcome is a
 * {@link Result}.
 *
 * @param scene      the scene to export.
 * @param renderer   the (offscreen) renderer used to draw and read back frames.
 * @param outputPath absolute destination path for the encoded video.
 * @param container  the export container, `"mp4"` or `"webm"` (Req 11.4).
 * @param deps       optional injected encoder client and camera.
 */
export async function exportScene(
  scene: SceneEngine,
  renderer: Renderer,
  outputPath: string,
  container: ExportContainer,
  deps: ExportDeps = {},
): Promise<Result<ExportResult, LocalizedError>> {
  const format = scene.activeFormat();
  const fps = format.fps;
  const duration = scene.totalDuration();
  const frames = frameCount(duration, fps);

  // Req 11.7: a scene with no content to export is rejected before FFmpeg is
  // ever spawned. A zero (or negative) duration, or a frame count that rounds to
  // zero, both mean there is nothing to encode.
  if (duration <= 0 || frames <= 0) {
    return err(localizedError("error.export.noContent"));
  }

  const encoder = deps.encoder ?? createTauriEncoderClient();
  const camera = deps.camera ?? IDENTITY_CAMERA;
  const background = scene.getScene().background;

  // Start the encoder. A spawn/argument failure is a generic export failure.
  let sessionId: number;
  try {
    sessionId = await encoder.start({
      container,
      width: format.width,
      height: format.height,
      fps,
      outputPath,
    });
  } catch (cause) {
    return err(toExportError(cause));
  }

  // Render and stream every frame. Any failure aborts: we attempt to finish the
  // session to release it, then report the failure with no path.
  for (let i = 0; i < frames; i++) {
    const t = Math.min(i / fps, duration);

    const state = scene.stateAt(t);
    if (!state.ok) {
      // stateAt should not fail for an in-range t; treat a surprise as a failure
      // and clean up the encoder session before reporting.
      await abandonSession(encoder, sessionId);
      return err(state.error);
    }

    renderer.beginFrame(format, camera, background);
    renderer.submit(state.value);
    renderer.endFrame();
    const pixels = renderer.readPixels();

    try {
      await encoder.sendFrame(sessionId, asBytes(pixels));
    } catch (cause) {
      await abandonSession(encoder, sessionId);
      return err(toExportError(cause));
    }
  }

  // Close stdin and await FFmpeg's exit.
  try {
    const result = await encoder.finish(sessionId);
    return ok({ outputPath: result.outputPath });
  } catch (cause) {
    return err(toExportError(cause));
  }
}

/**
 * Best-effort release of an encoder session after a mid-stream failure. The
 * session has already failed, so any error from finishing is swallowed — the
 * caller reports the original failure.
 */
async function abandonSession(encoder: EncoderClient, sessionId: number): Promise<void> {
  try {
    await encoder.finish(sessionId);
  } catch {
    // The session is already doomed; ignore secondary failures.
  }
}

/**
 * Build the production {@link EncoderClient} backed by Tauri IPC.
 *
 * Wraps the three Rust commands via `@tauri-apps/api`'s `invoke`, supplying the
 * `onEvent` {@link Channel} required by `encoder_start` (the events are not
 * needed by the export flow itself — the terminal result comes back from
 * `encoder_finish` — so the channel handler is a no-op here). The dynamic import
 * keeps `@tauri-apps/api` out of the module's load path so this file can be
 * imported (and the flow unit-tested with a mock) outside a Tauri runtime.
 */
export function createTauriEncoderClient(): EncoderClient {
  return {
    async start(options: EncoderStartOptions): Promise<number> {
      const { invoke, Channel } = await import("@tauri-apps/api/core");
      const onEvent = new Channel();
      return invoke<number>("encoder_start", { options, onEvent });
    },
    async sendFrame(sessionId: number, frame: Uint8Array): Promise<void> {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("encoder_send_frame", { sessionId, frame });
    },
    async finish(sessionId: number): Promise<EncoderFinishResult> {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<EncoderFinishResult>("encoder_finish", { sessionId });
    },
  };
}
