// Encoding pipeline (WebView side): frame-count math and frame capture that
// streams rendered RGBA frames to the FFmpeg sidecar managed by the Rust core.
// Populated by task 17.x.

// Frame-count math: round(totalDuration × fps) (task 17.1).
export { frameCount } from "./frame-count";

// Export flow: drives the offscreen renderer + FFmpeg sidecar to encode a Scene,
// rejecting zero-duration scenes and reporting the output path or a localized
// failure (task 17.4).
export { exportScene, createTauriEncoderClient } from "./export-flow";
export type {
  ExportContainer,
  ExportDeps,
  ExportResult,
  EncoderClient,
  EncoderStartOptions,
  EncoderFinishResult,
} from "./export-flow";
