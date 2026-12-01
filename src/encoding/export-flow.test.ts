import { describe, it, expect } from "vitest";
import { SceneEngine, TextPrimitive } from "@engine/index";
import type { Renderer, RenderTarget } from "@render/index";
import type { DrawCommand } from "@render/index";
import { frameCount } from "@encoding/frame-count";
import {
  exportScene,
  type EncoderClient,
  type EncoderStartOptions,
  type EncoderFinishResult,
} from "@encoding/export-flow";

// --- test doubles -----------------------------------------------------------

/**
 * A recording stand-in for the offscreen renderer. It tracks the per-frame
 * cycle without touching a real canvas, and returns a small RGBA buffer from
 * `readPixels` (the export flow does not validate the buffer size — that is the
 * Rust side's responsibility).
 */
class FakeRenderer implements Renderer {
  beginFrameCalls = 0;
  submitCalls = 0;
  endFrameCalls = 0;
  readPixelsCalls = 0;

  constructor(
    private readonly w: number,
    private readonly h: number,
  ) {}

  get target(): RenderTarget {
    return { width: this.w, height: this.h };
  }

  beginFrame(): void {
    this.beginFrameCalls += 1;
  }

  submit(_commands: DrawCommand[]): void {
    this.submitCalls += 1;
  }

  endFrame(): void {
    this.endFrameCalls += 1;
  }

  readPixels(): Uint8ClampedArray {
    this.readPixelsCalls += 1;
    return new Uint8ClampedArray(4);
  }
}

/** The Rust `ShellError` shape rejected by encoder IPC calls. */
interface ShellError {
  code: string;
  resource: string;
  message: string;
}

/** Behavior knobs for {@link MockEncoder}. */
interface MockEncoderConfig {
  /** Reject `start` with this error instead of spawning. */
  startError?: ShellError;
  /** Reject `sendFrame` for the Nth (zero-based) frame with this error. */
  sendFrameError?: { atIndex: number; error: ShellError };
  /** Reject `finish` with this error instead of resolving. */
  finishError?: ShellError;
}

/**
 * An in-memory {@link EncoderClient} that records calls and can be configured to
 * fail at a chosen step, standing in for the Tauri/FFmpeg backend.
 */
class MockEncoder implements EncoderClient {
  readonly started: EncoderStartOptions[] = [];
  readonly frames: Uint8Array[] = [];
  finishCalls = 0;
  private readonly sessionId = 42;

  constructor(private readonly config: MockEncoderConfig = {}) {}

  async start(options: EncoderStartOptions): Promise<number> {
    if (this.config.startError) {
      throw this.config.startError;
    }
    this.started.push(options);
    return this.sessionId;
  }

  async sendFrame(_sessionId: number, frame: Uint8Array): Promise<void> {
    const fail = this.config.sendFrameError;
    if (fail && fail.atIndex === this.frames.length) {
      throw fail.error;
    }
    this.frames.push(frame);
  }

  async finish(_sessionId: number): Promise<EncoderFinishResult> {
    this.finishCalls += 1;
    if (this.config.finishError) {
      throw this.config.finishError;
    }
    const last = this.started.at(-1);
    return { outputPath: last?.outputPath ?? "" };
  }
}

// --- scene builders ---------------------------------------------------------

/** A fresh empty scene (no timeline entries) at the default format. */
function emptyScene(): SceneEngine {
  return new SceneEngine();
}

/**
 * A scene with one text primitive and a single `fadeIn` scheduled for
 * `durationSeconds` at the given format, so its total duration is
 * `durationSeconds`.
 */
function sceneWithDuration(formatId: string, durationSeconds: number): SceneEngine {
  const engine = new SceneEngine();
  const setFmt = engine.setActiveFormat(formatId);
  expect(setFmt.ok).toBe(true);

  const text = new TextPrimitive({ text: "hello" });
  engine.addPrimitive(null, text);

  const played = engine.play({ kind: "fadeIn", targetId: text.id, easing: "linear" }, durationSeconds);
  expect(played.ok).toBe(true);
  return engine;
}

// --- tests ------------------------------------------------------------------

describe("exportScene — zero-duration rejection (Req 11.7)", () => {
  it("rejects a zero-duration scene with a localized no-content error and never starts the encoder", async () => {
    const engine = emptyScene();
    expect(engine.totalDuration()).toBe(0);

    const encoder = new MockEncoder();
    const renderer = new FakeRenderer(1920, 1080);

    const result = await exportScene(engine, renderer, "C:/out/empty.mp4", "mp4", { encoder });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.key).toBe("error.export.noContent");
    }
    // FFmpeg must not be spawned for an empty scene.
    expect(encoder.started).toHaveLength(0);
    expect(renderer.beginFrameCalls).toBe(0);
  });
});

describe("exportScene — success path (Req 11.1, 11.5)", () => {
  it("streams exactly frameCount frames and reports the output path", async () => {
    // square_hd is 1080x1080 @ 30fps; 0.1s -> round(3) = 3 frames.
    const engine = sceneWithDuration("square_hd", 0.1);
    const expectedFrames = frameCount(engine.totalDuration(), engine.activeFormat().fps);
    expect(expectedFrames).toBe(3);

    const encoder = new MockEncoder();
    const renderer = new FakeRenderer(1080, 1080);
    const outputPath = "C:/out/scene.webm";

    const result = await exportScene(engine, renderer, outputPath, "webm", { encoder });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.outputPath).toBe(outputPath);
    }

    // One start, frameCount frames streamed, one finish.
    expect(encoder.started).toHaveLength(1);
    expect(encoder.frames).toHaveLength(expectedFrames);
    expect(encoder.finishCalls).toBe(1);

    // The renderer ran a full begin/submit/end/read cycle per frame.
    expect(renderer.beginFrameCalls).toBe(expectedFrames);
    expect(renderer.submitCalls).toBe(expectedFrames);
    expect(renderer.endFrameCalls).toBe(expectedFrames);
    expect(renderer.readPixelsCalls).toBe(expectedFrames);
  });

  it("passes the active format resolution, fps, container, and output path to the encoder", async () => {
    const engine = sceneWithDuration("youtube_hd", 0.05); // 1920x1080 @ 60fps -> round(3) = 3 frames
    const encoder = new MockEncoder();
    const renderer = new FakeRenderer(1920, 1080);

    const result = await exportScene(engine, renderer, "C:/out/clip.mp4", "mp4", { encoder });

    expect(result.ok).toBe(true);
    expect(encoder.started).toHaveLength(1);
    expect(encoder.started[0]).toEqual({
      container: "mp4",
      width: 1920,
      height: 1080,
      fps: 60,
      outputPath: "C:/out/clip.mp4",
    });
  });
});

describe("exportScene — frame count matches duration × fps (Req 11.3 path)", () => {
  it("streams round(duration × fps) frames for several durations", async () => {
    const cases: Array<{ formatId: string; duration: number }> = [
      { formatId: "square_hd", duration: 0.2 }, // 30fps -> 6
      { formatId: "vertical_hd", duration: 0.1 }, // 30fps -> 3
      { formatId: "youtube_hd", duration: 0.05 }, // 60fps -> 3
    ];

    for (const { formatId, duration } of cases) {
      const engine = sceneWithDuration(formatId, duration);
      const fps = engine.activeFormat().fps;
      const expected = frameCount(duration, fps);

      const encoder = new MockEncoder();
      const renderer = new FakeRenderer(engine.activeFormat().width, engine.activeFormat().height);

      const result = await exportScene(engine, renderer, `C:/out/${formatId}.mp4`, "mp4", { encoder });

      expect(result.ok).toBe(true);
      expect(encoder.frames).toHaveLength(expected);
    }
  });
});

describe("exportScene — failure reporting with no path (Req 11.6, 11.8)", () => {
  it("reports the encoder-terminated message when finish fails with encoder_failed", async () => {
    const engine = sceneWithDuration("square_hd", 0.1);
    const encoder = new MockEncoder({
      finishError: { code: "encoder_failed", resource: "C:/out/x.mp4", message: "exited 1" },
    });
    const renderer = new FakeRenderer(1080, 1080);

    const result = await exportScene(engine, renderer, "C:/out/x.mp4", "mp4", { encoder });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      // Encoder termination maps to the dedicated message (Req 11.8)...
      expect(result.error.key).toBe("error.export.encoderTerminated");
      // ...and no output path is part of a failed Result (Req 11.6).
      expect("outputPath" in result).toBe(false);
    }
  });

  it("reports the encoder-terminated message when a frame write fails mid-stream", async () => {
    const engine = sceneWithDuration("square_hd", 0.2); // 6 frames
    const encoder = new MockEncoder({
      sendFrameError: {
        atIndex: 2,
        error: { code: "encoder_write_failed", resource: "ffmpeg", message: "broken pipe" },
      },
    });
    const renderer = new FakeRenderer(1080, 1080);

    const result = await exportScene(engine, renderer, "C:/out/y.mp4", "mp4", { encoder });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.key).toBe("error.export.encoderTerminated");
    }
    // It stopped at the failing frame: frames 0 and 1 were written, frame 2 threw.
    expect(encoder.frames).toHaveLength(2);
    // The session was released after the failure.
    expect(encoder.finishCalls).toBe(1);
  });

  it("reports a generic export failure when the encoder cannot be spawned", async () => {
    const engine = sceneWithDuration("square_hd", 0.1);
    const encoder = new MockEncoder({
      startError: { code: "encoder_spawn_failed", resource: "ffmpeg", message: "sidecar not found" },
    });
    const renderer = new FakeRenderer(1080, 1080);

    const result = await exportScene(engine, renderer, "C:/out/z.mp4", "mp4", { encoder });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.key).toBe("error.export.failed");
      expect(result.error.params?.reason).toBe("sidecar not found");
    }
    // No frames were rendered or streamed once the spawn failed.
    expect(encoder.frames).toHaveLength(0);
    expect(renderer.beginFrameCalls).toBe(0);
  });

  it("reports a generic export failure for a non-ShellError rejection", async () => {
    const engine = sceneWithDuration("square_hd", 0.1);

    // An encoder whose finish rejects with a plain Error (not a ShellError).
    const encoder: EncoderClient = {
      async start() {
        return 1;
      },
      async sendFrame() {
        /* accept all frames */
      },
      async finish() {
        throw new Error("unexpected boom");
      },
    };
    const renderer = new FakeRenderer(1080, 1080);

    const result = await exportScene(engine, renderer, "C:/out/w.mp4", "mp4", { encoder });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.key).toBe("error.export.failed");
      expect(result.error.params?.reason).toBe("unexpected boom");
    }
  });
});

describe("exportScene — frame times stay within scene duration", () => {
  it("queries stateAt only with times in [0, totalDuration]", async () => {
    const engine = sceneWithDuration("square_hd", 0.2);
    const duration = engine.totalDuration();

    // Spy on stateAt to capture every queried time.
    const queried: number[] = [];
    const realStateAt = engine.stateAt.bind(engine);
    engine.stateAt = (t: number) => {
      queried.push(t);
      return realStateAt(t);
    };

    const encoder = new MockEncoder();
    const renderer = new FakeRenderer(1080, 1080);

    const result = await exportScene(engine, renderer, "C:/out/clamp.mp4", "mp4", { encoder });

    expect(result.ok).toBe(true);
    expect(queried.length).toBeGreaterThan(0);
    for (const t of queried) {
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(duration);
    }
  });
});
