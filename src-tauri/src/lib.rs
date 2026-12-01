// Vivace Tauri 2 core library.
//
// Privileged operations the WebView cannot perform directly (file system,
// process spawning, reading bundled resources) are exposed here as IPC commands.
// The startup/bundled-resource loading flow (task 16.2) and the encoder streaming
// channel (task 17.x) build on top of this command surface.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::async_runtime::{channel, Receiver, Sender};
use tauri::ipc::Channel;
use tauri::{Manager, State};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// Stable, machine-readable code the WebView maps to a localized message.
///
/// The Rust core does not own user-facing copy (that lives in the localization
/// service, Req 3.x); it returns a structured code plus the offending resource
/// path so the WebView can build a localized, resource-identifying message
/// (Req 1.6, 14.4).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ShellErrorCode {
    /// The requested bundled resource could not be located.
    ResourceNotFound,
    /// The bundled resource was located but could not be read.
    ResourceUnreadable,
    /// A project file could not be read from disk.
    ProjectReadFailed,
    /// A project file could not be written to disk.
    ProjectWriteFailed,
    /// The FFmpeg sidecar could not be located or spawned.
    EncoderSpawnFailed,
    /// A requested export was not found (it was never started or already
    /// finished) so frames cannot be fed and the encode cannot be awaited.
    EncoderSessionNotFound,
    /// Writing a frame buffer to the encoder's stdin failed (for example the
    /// process terminated early and the pipe is closed).
    EncoderWriteFailed,
    /// The requested container/codec combination is not supported.
    EncoderUnsupportedFormat,
    /// A frame buffer did not match the expected size for the configured
    /// resolution and pixel format.
    EncoderFrameSizeMismatch,
    /// The encoder process terminated with a non-zero/abnormal status, or
    /// ended before encoding completed (Req 11.8).
    EncoderFailed,
}

/// Serializable error returned to the WebView from IPC commands.
///
/// `code` is a stable identifier the WebView maps to a localized string,
/// `resource` names the file or bundled resource involved (so the message can
/// identify it per Req 1.6 / Req 14.4), and `message` carries the underlying
/// OS-level detail for diagnostics/logs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellError {
    pub code: ShellErrorCode,
    pub resource: String,
    pub message: String,
}

impl ShellError {
    fn new(code: ShellErrorCode, resource: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code,
            resource: resource.into(),
            message: message.into(),
        }
    }
}

impl std::fmt::Display for ShellError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{:?} for resource '{}': {}",
            self.code, self.resource, self.message
        )
    }
}

// Implementing `Error` lets a `ShellError` be returned from the Tauri `setup`
// hook as a `Box<dyn std::error::Error>`, which halts startup (see `run`).
impl std::error::Error for ShellError {}

/// Bundled resources that MUST be present and readable before the Authoring GUI
/// is shown. The startup sequence verifies each one; a missing or unreadable
/// entry halts startup without opening the window (Req 1.6, 1.7).
///
/// Paths are relative to the bundle's resource directory (they mirror the
/// `bundle.resources` entries in `tauri.conf.json`). The set covers the three
/// required-resource categories from the design's startup sequence: the locale
/// bundles, the bundled font manifest, and the FFmpeg sidecar metadata.
pub const REQUIRED_STARTUP_RESOURCES: &[&str] = &[
    "resources/locales/en.json",
    "resources/locales/es.json",
    "resources/fonts/fonts.json",
    "resources/ffmpeg/sidecar.json",
];

/// Reads a bundled resource by its path relative to the bundle's resource
/// directory and returns its raw contents.
///
/// Returns a typed [`ShellError`] (naming the resource) if the resource cannot
/// be resolved, does not exist, or cannot be read. Does not panic on expected
/// failures (Req 1.4).
#[tauri::command]
fn read_bundled_resource(
    app: tauri::AppHandle,
    rel_path: String,
) -> Result<Vec<u8>, ShellError> {
    let resolved = app
        .path()
        .resolve(&rel_path, tauri::path::BaseDirectory::Resource)
        .map_err(|e| ShellError::new(ShellErrorCode::ResourceNotFound, &rel_path, e.to_string()))?;

    if !resolved.exists() {
        return Err(ShellError::new(
            ShellErrorCode::ResourceNotFound,
            &rel_path,
            format!("resource not found at {}", resolved.display()),
        ));
    }

    std::fs::read(&resolved)
        .map_err(|e| ShellError::new(ShellErrorCode::ResourceUnreadable, &rel_path, e.to_string()))
}

/// Writes serialized project JSON to the given absolute path (Req 14.1).
///
/// Returns a typed [`ShellError`] (naming the file) if the write fails.
#[tauri::command]
fn save_project(path: String, json: String) -> Result<(), ShellError> {
    std::fs::write(&path, json)
        .map_err(|e| ShellError::new(ShellErrorCode::ProjectWriteFailed, &path, e.to_string()))
}

/// Reads project JSON from the given absolute path (Req 14.2).
///
/// Returns the file contents as a string, or a typed [`ShellError`] (naming the
/// file) if the read fails. Parsing/validation of the JSON is the WebView's
/// responsibility (handled by `ProjectStore.deserialize`).
#[tauri::command]
fn open_project(path: String) -> Result<String, ShellError> {
    std::fs::read_to_string(&path)
        .map_err(|e| ShellError::new(ShellErrorCode::ProjectReadFailed, &path, e.to_string()))
}

/// Returns the application's semantic version from the bundle metadata (Req 2.3).
#[tauri::command]
fn app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

// ===========================================================================
// Encoding pipeline (Req 11.1, 11.2, 11.4) — EncoderController + streaming.
//
// Frame capture lives in the WebView (only it can read the canvas). The
// EncoderController is the Rust half: it spawns the bundled FFmpeg sidecar as a
// `rawvideo`/RGBA consumer and pipes the captured frames into its stdin, then
// awaits the process exit and surfaces a typed result.
//
// The streaming surface is three IPC commands rather than one, because frames
// arrive incrementally as the WebView renders each timeline position (see the
// design's "Encoding Pipeline" sequence diagram):
//
//   1. `encoder_start`      — spawn FFmpeg for the chosen container/resolution/fps,
//                             register a session, and return its id. The caller
//                             also passes a `tauri::ipc::Channel` the controller
//                             streams progress/terminal events back through.
//   2. `encoder_send_frame` — write one RGBA frame buffer to FFmpeg's stdin.
//   3. `encoder_finish`     — close stdin (EOF) and await the process exit,
//                             returning the output path on success or a typed
//                             error on failure / early termination.
//
// Note on the Tauri channel direction: `tauri::ipc::Channel` streams from Rust
// to the WebView, so it carries encoder *events* (started / stderr / terminated)
// back to the UI while frame *bytes* travel inbound through `encoder_send_frame`.
// Together they are the bidirectional "channel" the design depicts.
//
// The higher-level export flow (capturing frames for `0..frameCount`, rejecting
// zero-duration scenes, reporting the path to the user) is task 17.4 and lives
// in the WebView; this module only provides the controller + streaming surface.
// ===========================================================================

/// The bundled FFmpeg sidecar's name. Spawned via the shell plugin's sidecar
/// API. For a packaged build this name must also be declared in
/// `tauri.conf.json > bundle > externalBin` (with the per-target-triple binary
/// vendored next to it); see `resources/ffmpeg/sidecar.json` for the metadata
/// the startup sequence verifies.
const FFMPEG_SIDECAR: &str = "ffmpeg";

/// Bytes per pixel for the `rgba` input pixel format FFmpeg is configured to
/// read (8-bit R, G, B, A).
const RGBA_BYTES_PER_PIXEL: usize = 4;

/// Caps the amount of FFmpeg stderr retained for failure diagnostics so a
/// chatty encoder cannot grow this unboundedly.
const STDERR_TAIL_LIMIT: usize = 8 * 1024;

/// Parameters for a single export, supplied by the WebView when it starts an
/// encode. `container` selects the codec/muxer (see [`output_args`]); `width`,
/// `height`, and `fps` come from the active Output_Format (Req 11.2); and
/// `output_path` is the absolute destination file.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeOptions {
    /// Export container: `"mp4"` or `"webm"`.
    pub container: String,
    /// Frame width in pixels (active Output_Format resolution).
    pub width: u32,
    /// Frame height in pixels (active Output_Format resolution).
    pub height: u32,
    /// Frames per second (active Output_Format frame rate).
    pub fps: u32,
    /// Absolute path of the file FFmpeg writes.
    pub output_path: String,
}

/// Reported to the WebView when an encode finishes successfully (Req 11.5 is
/// owned by task 17.4, which forwards this path to the user).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncodeResult {
    /// The path FFmpeg wrote the encoded video to.
    pub output_path: String,
}

/// Progress/terminal events streamed from the controller back to the WebView
/// through the `tauri::ipc::Channel` supplied to [`encoder_start`].
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "event")]
pub enum EncoderEvent {
    /// The sidecar spawned and the session is ready to receive frames.
    #[serde(rename_all = "camelCase")]
    Started { session_id: u32 },
    /// A line FFmpeg wrote to stderr (progress, warnings, errors).
    Stderr { line: String },
    /// The process terminated; `code` is its exit status (`None` if killed by a
    /// signal). A `code` other than `Some(0)` indicates failure (Req 11.8).
    Terminated { code: Option<i32> },
}

/// The terminal outcome of an encode, computed once the FFmpeg process exits.
#[derive(Debug, Clone)]
enum EncodeOutcome {
    /// FFmpeg exited cleanly (status 0).
    Success,
    /// FFmpeg exited non-zero, was killed, or ended before completing
    /// (Req 11.8). `detail` carries the tail of stderr for diagnostics.
    Failure { code: Option<i32>, detail: String },
}

/// A live encode: the spawned process handle (for feeding frames and closing
/// stdin), the expected per-frame byte length (for validation), the destination
/// path, and the receiver that resolves once the process exits.
struct EncoderSession {
    child: CommandChild,
    expected_frame_len: usize,
    output_path: String,
    result_rx: Receiver<EncodeOutcome>,
}

/// Tauri-managed registry of in-flight encode sessions keyed by a monotonic id.
#[derive(Default)]
pub struct EncoderRegistry {
    sessions: Mutex<HashMap<u32, EncoderSession>>,
    next_id: AtomicU32,
}

/// The number of bytes one RGBA frame occupies at the given resolution.
///
/// Pulled out as a pure function so frame-size validation is unit-testable
/// without spawning a process. Uses `usize` arithmetic to avoid overflow at
/// large resolutions.
fn expected_frame_len(width: u32, height: u32) -> usize {
    (width as usize) * (height as usize) * RGBA_BYTES_PER_PIXEL
}

/// Builds the codec/muxer-specific FFmpeg output arguments for a container.
///
/// - `mp4`  → H.264 (`libx264`) with `yuv420p` for broad player compatibility,
///   plus `+faststart` so the moov atom is front-loaded (Req 11.4).
/// - `webm` → VP9 (`libvpx-vp9`), also `yuv420p` (Req 11.4).
///
/// Any other value is rejected with [`ShellErrorCode::EncoderUnsupportedFormat`]
/// so an unknown export format is a structured, localizable error rather than a
/// confusing FFmpeg failure.
fn output_args(container: &str, output_path: &str) -> Result<Vec<String>, ShellError> {
    match container {
        "mp4" => Ok(vec![
            "-c:v".into(),
            "libx264".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
            "-movflags".into(),
            "+faststart".into(),
            "-f".into(),
            "mp4".into(),
            output_path.into(),
        ]),
        "webm" => Ok(vec![
            "-c:v".into(),
            "libvpx-vp9".into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
            "-f".into(),
            "webm".into(),
            output_path.into(),
        ]),
        other => Err(ShellError::new(
            ShellErrorCode::EncoderUnsupportedFormat,
            other.to_string(),
            format!("unsupported export container '{other}'; expected 'mp4' or 'webm'"),
        )),
    }
}

/// Assembles the full FFmpeg argument list for an export.
///
/// The input half declares a headerless `rawvideo` stream of `rgba` pixels at
/// the scene's resolution and frame rate read from stdin (`pipe:0`), with audio
/// disabled (`-an`); the output half is the container-specific encoder from
/// [`output_args`]. `-y` overwrites any existing file at the destination.
/// (Req 11.1, 11.2, 11.4)
fn build_ffmpeg_args(options: &EncodeOptions) -> Result<Vec<String>, ShellError> {
    let mut args: Vec<String> = vec![
        "-y".into(),
        // --- input: raw RGBA frames from stdin ---
        "-f".into(),
        "rawvideo".into(),
        "-pixel_format".into(),
        "rgba".into(),
        "-video_size".into(),
        format!("{}x{}", options.width, options.height),
        "-framerate".into(),
        options.fps.to_string(),
        "-i".into(),
        "pipe:0".into(),
        "-an".into(),
    ];
    args.extend(output_args(&options.container, &options.output_path)?);
    Ok(args)
}

/// Maps an FFmpeg exit status to an [`EncodeOutcome`]. Success is defined as a
/// zero exit code; anything else (non-zero, or `None` from a signal/kill) is a
/// failure (Req 11.8).
fn outcome_for(code: Option<i32>, stderr_tail: String) -> EncodeOutcome {
    if code == Some(0) {
        EncodeOutcome::Success
    } else {
        EncodeOutcome::Failure {
            code,
            detail: stderr_tail,
        }
    }
}

/// Drains the sidecar's event stream until the process exits.
///
/// Running this on the async runtime is what prevents a pipe deadlock: the shell
/// plugin's event channel has capacity 1 and its stderr reader blocks once full,
/// which would otherwise stall FFmpeg (and our stdin writes) the moment it
/// emitted progress. Forwards stderr lines and the terminal status to the
/// WebView via `on_event`, retains a bounded stderr tail for diagnostics, and
/// finally publishes the computed [`EncodeOutcome`] so `encoder_finish` can
/// resolve.
async fn drain_encoder_events(
    mut rx: Receiver<CommandEvent>,
    result_tx: Sender<EncodeOutcome>,
    on_event: Channel<EncoderEvent>,
) {
    let mut stderr_tail = String::new();
    let mut code: Option<i32> = None;

    while let Some(event) = rx.recv().await {
        match event {
            CommandEvent::Stderr(bytes) => {
                let line = String::from_utf8_lossy(&bytes).into_owned();
                append_bounded(&mut stderr_tail, &line);
                let _ = on_event.send(EncoderEvent::Stderr { line });
            }
            // FFmpeg may report fatal errors on stderr; stdout is unused for our
            // file-output invocation but is drained to keep the pipe flowing.
            CommandEvent::Stdout(_) => {}
            CommandEvent::Error(message) => {
                append_bounded(&mut stderr_tail, &message);
            }
            CommandEvent::Terminated(payload) => {
                code = payload.code;
                let _ = on_event.send(EncoderEvent::Terminated { code });
            }
            // `CommandEvent` is non-exhaustive; ignore future variants.
            _ => {}
        }
    }

    // The senders are dropped once the process is fully reaped, so reaching here
    // means FFmpeg has exited and `code` reflects its final status.
    let _ = result_tx.send(outcome_for(code, stderr_tail)).await;
}

/// Appends `line` to `tail`, keeping only the most recent [`STDERR_TAIL_LIMIT`]
/// bytes so diagnostics never grow without bound.
fn append_bounded(tail: &mut String, line: &str) {
    if !tail.is_empty() {
        tail.push('\n');
    }
    tail.push_str(line);
    if tail.len() > STDERR_TAIL_LIMIT {
        // Drop from the front on a char boundary to retain the latest output.
        let cut = tail.len() - STDERR_TAIL_LIMIT;
        let boundary = (cut..tail.len())
            .find(|&i| tail.is_char_boundary(i))
            .unwrap_or_else(|| tail.len());
        let trimmed = tail[boundary..].to_string();
        *tail = trimmed;
    }
}

/// Spawns the FFmpeg sidecar for an export and registers a streaming session
/// (Req 11.1, 11.2, 11.4).
///
/// Builds the argument list for the requested container/resolution/fps, starts
/// the sidecar, and begins draining its events on the async runtime (streaming
/// progress back through `on_event`). Returns the new session id the WebView
/// uses for subsequent [`encoder_send_frame`] / [`encoder_finish`] calls.
///
/// A bad container yields [`ShellErrorCode::EncoderUnsupportedFormat`]; a sidecar
/// that cannot be located or spawned yields [`ShellErrorCode::EncoderSpawnFailed`].
#[tauri::command]
fn encoder_start(
    app: tauri::AppHandle,
    registry: State<'_, EncoderRegistry>,
    options: EncodeOptions,
    on_event: Channel<EncoderEvent>,
) -> Result<u32, ShellError> {
    let args = build_ffmpeg_args(&options)?;

    let command = app
        .shell()
        .sidecar(FFMPEG_SIDECAR)
        .map_err(|e| {
            ShellError::new(ShellErrorCode::EncoderSpawnFailed, FFMPEG_SIDECAR, e.to_string())
        })?
        .args(args);

    let (rx, child) = command.spawn().map_err(|e| {
        ShellError::new(ShellErrorCode::EncoderSpawnFailed, FFMPEG_SIDECAR, e.to_string())
    })?;

    let (result_tx, result_rx) = channel::<EncodeOutcome>(1);
    let drain_channel = on_event.clone();
    tauri::async_runtime::spawn(drain_encoder_events(rx, result_tx, drain_channel));

    let session_id = registry.next_id.fetch_add(1, Ordering::Relaxed);
    {
        let mut sessions = registry
            .sessions
            .lock()
            .map_err(|e| poisoned_registry_error(e))?;
        sessions.insert(
            session_id,
            EncoderSession {
                child,
                expected_frame_len: expected_frame_len(options.width, options.height),
                output_path: options.output_path,
                result_rx,
            },
        );
    }

    let _ = on_event.send(EncoderEvent::Started { session_id });
    Ok(session_id)
}

/// Writes one RGBA frame buffer to the encoder's stdin (Req 11.1).
///
/// Validates the buffer length against the session's configured resolution so a
/// mis-sized frame is rejected with a typed error instead of corrupting the
/// stream. A closed pipe (FFmpeg already terminated) surfaces as
/// [`ShellErrorCode::EncoderWriteFailed`]; an unknown session as
/// [`ShellErrorCode::EncoderSessionNotFound`].
#[tauri::command]
fn encoder_send_frame(
    registry: State<'_, EncoderRegistry>,
    session_id: u32,
    frame: Vec<u8>,
) -> Result<(), ShellError> {
    let mut sessions = registry
        .sessions
        .lock()
        .map_err(|e| poisoned_registry_error(e))?;
    let session = sessions.get_mut(&session_id).ok_or_else(|| {
        ShellError::new(
            ShellErrorCode::EncoderSessionNotFound,
            format!("encoder session {session_id}"),
            "no active encoder session for the given id",
        )
    })?;

    if frame.len() != session.expected_frame_len {
        return Err(ShellError::new(
            ShellErrorCode::EncoderFrameSizeMismatch,
            FFMPEG_SIDECAR,
            format!(
                "frame is {} bytes but the configured resolution expects {} bytes",
                frame.len(),
                session.expected_frame_len
            ),
        ));
    }

    session.child.write(&frame).map_err(|e| {
        ShellError::new(ShellErrorCode::EncoderWriteFailed, FFMPEG_SIDECAR, e.to_string())
    })
}

/// Closes the encoder's stdin and awaits the FFmpeg process exit (Req 11.4, 11.8).
///
/// Dropping the session's process handle closes stdin, so FFmpeg sees EOF,
/// finalizes the container, and exits. This awaits the terminal outcome reported
/// by the drain task: on a clean exit it returns the [`EncodeResult`] output
/// path; on a non-zero exit, kill, or early termination it returns
/// [`ShellErrorCode::EncoderFailed`] with the stderr tail (and no path, per
/// Req 11.6 / 11.8). An unknown id yields
/// [`ShellErrorCode::EncoderSessionNotFound`].
#[tauri::command]
async fn encoder_finish(
    registry: State<'_, EncoderRegistry>,
    session_id: u32,
) -> Result<EncodeResult, ShellError> {
    // Take the session out under a short lock; never hold the guard across await.
    let session = {
        let mut sessions = registry
            .sessions
            .lock()
            .map_err(|e| poisoned_registry_error(e))?;
        sessions.remove(&session_id)
    }
    .ok_or_else(|| {
        ShellError::new(
            ShellErrorCode::EncoderSessionNotFound,
            format!("encoder session {session_id}"),
            "no active encoder session to finish",
        )
    })?;

    let EncoderSession {
        child,
        output_path,
        mut result_rx,
        ..
    } = session;

    // Closing stdin (by dropping the handle) signals end-of-stream to FFmpeg.
    // The shell plugin's wait thread keeps its own handle, so the process is
    // still reaped after this drop.
    drop(child);

    match result_rx.recv().await {
        Some(EncodeOutcome::Success) => Ok(EncodeResult { output_path }),
        Some(EncodeOutcome::Failure { code, detail }) => Err(ShellError::new(
            ShellErrorCode::EncoderFailed,
            output_path,
            format!(
                "encoder exited with {} — {}",
                code.map(|c| c.to_string())
                    .unwrap_or_else(|| "no exit code (terminated by signal)".into()),
                if detail.is_empty() {
                    "no error output".to_string()
                } else {
                    detail
                }
            ),
        )),
        // The drain task ended without publishing an outcome (should not happen);
        // treat as a failure so no output path is reported (Req 11.6).
        None => Err(ShellError::new(
            ShellErrorCode::EncoderFailed,
            output_path,
            "encoder ended without reporting a terminal status",
        )),
    }
}

/// Builds a typed error for a poisoned registry mutex so a panicked lock holder
/// surfaces as a structured failure rather than a panic in command handling.
fn poisoned_registry_error<T>(err: std::sync::PoisonError<T>) -> ShellError {
    ShellError::new(
        ShellErrorCode::EncoderSessionNotFound,
        "encoder registry",
        format!("encoder session registry lock was poisoned: {err}"),
    )
}

/// Confirms a resolved path exists and is readable, returning a typed
/// [`ShellError`] (naming the original bundle-relative `rel_path`) on failure.
///
/// "Readable" is verified by actually opening the file rather than trusting a
/// stat: a resource can exist yet be unreadable (permissions, a directory in
/// place of a file, a corrupt entry), and Req 1.6 treats "missing OR unreadable"
/// identically. The file handle is dropped immediately.
///
/// This is split out from path resolution so it can be unit-tested directly
/// against real temp files without constructing a `tauri::AppHandle`.
fn check_resource_at(rel_path: &str, resolved: &std::path::Path) -> Result<(), ShellError> {
    if !resolved.exists() {
        return Err(ShellError::new(
            ShellErrorCode::ResourceNotFound,
            rel_path,
            format!("resource not found at {}", resolved.display()),
        ));
    }

    // A required resource must be a regular file. A directory in place of a file
    // is unreadable-as-a-resource; reject it explicitly, because on Linux
    // `File::open` on a directory SUCCEEDS (the failure only surfaces on a later
    // read), so opening alone is not enough to prove "readable file".
    if resolved.is_dir() {
        return Err(ShellError::new(
            ShellErrorCode::ResourceUnreadable,
            rel_path,
            format!("expected a file but found a directory at {}", resolved.display()),
        ));
    }

    // Prove the resource is genuinely readable by opening AND reading one byte:
    // an open can succeed on entries that cannot actually be read, so the read
    // is what surfaces permission/corruption failures portably. The handle and
    // the byte are dropped immediately; the whole payload is never loaded.
    use std::io::Read;
    std::fs::File::open(resolved)
        .and_then(|mut file| {
            let mut probe = [0u8; 1];
            match file.read(&mut probe) {
                // 0 bytes means an empty (but readable) file — still valid.
                Ok(_) => Ok(()),
                Err(e) => Err(e),
            }
        })
        .map_err(|e| ShellError::new(ShellErrorCode::ResourceUnreadable, rel_path, e.to_string()))
}

/// Resolves a bundle-relative resource path to an absolute path on disk and
/// confirms it exists and is readable, returning a typed [`ShellError`] (naming
/// the resource) on any failure. Callers that need the bytes use
/// [`read_bundled_resource`].
fn verify_bundled_resource(app: &tauri::AppHandle, rel_path: &str) -> Result<(), ShellError> {
    let resolved = app
        .path()
        .resolve(rel_path, tauri::path::BaseDirectory::Resource)
        .map_err(|e| ShellError::new(ShellErrorCode::ResourceNotFound, rel_path, e.to_string()))?;

    check_resource_at(rel_path, &resolved)
}

/// Verifies every entry in [`REQUIRED_STARTUP_RESOURCES`] is present and
/// readable. Returns the first failing resource as a typed [`ShellError`] so the
/// caller can surface a localized, resource-identifying message and halt
/// (Req 1.6, 1.7).
///
/// This performs only local file-system reads — no network access, no elevation,
/// no installation step — satisfying Req 1.2 and 1.7.
fn verify_required_startup_resources(app: &tauri::AppHandle) -> Result<(), ShellError> {
    for rel_path in REQUIRED_STARTUP_RESOURCES {
        verify_bundled_resource(app, rel_path)?;
    }
    Ok(())
}

/// The startup sequence run before the Authoring GUI is presented (Req 1).
///
/// 1. Verifies the required bundled resources (locale bundles, fonts, FFmpeg
///    sidecar metadata) are present and readable.
/// 2. On a missing/unreadable resource: logs a clear diagnostic naming the
///    resource and returns the error so [`run`]'s setup hook aborts startup
///    *without* opening the window (Req 1.6, 1.7). The structured [`ShellError`]
///    (code + resource) lets the WebView build a localized message via the
///    `error.startup.resourceUnreadable` key when a window can be shown; when it
///    cannot, the logged error is the fail-fast path.
/// 3. On success: returns `Ok(())`, letting the configured main window present
///    the Authoring GUI.
///
/// Uses only local resources; performs no network access (Req 1.4, 1.7).
fn run_startup_sequence(app: &tauri::AppHandle) -> Result<(), ShellError> {
    match verify_required_startup_resources(app) {
        Ok(()) => Ok(()),
        Err(err) => {
            // Fail-fast diagnostic. The window may not be presentable, so this
            // log is the guaranteed signal; the typed error carries the resource
            // name for the WebView to localize (Req 1.6) when a window exists.
            eprintln!(
                "vivace: startup halted — required resource '{}' is missing or unreadable ({})",
                err.resource, err.message
            );
            Err(err)
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(EncoderRegistry::default())
        .invoke_handler(tauri::generate_handler![
            read_bundled_resource,
            save_project,
            open_project,
            app_version,
            encoder_start,
            encoder_send_frame,
            encoder_finish
        ])
        .setup(|app| {
            // Verify required bundled resources before the GUI is shown. On
            // failure this returns an error from `setup`, which aborts the
            // Tauri run lifecycle so the Authoring GUI window never opens
            // (Req 1.7). On success the configured main window proceeds to
            // present the Authoring GUI (Req 1.3).
            run_startup_sequence(app.handle())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Vivace application");
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds a unique temporary file path without adding a dependency.
    fn temp_path(label: &str) -> std::path::PathBuf {
        use std::time::{SystemTime, UNIX_EPOCH};
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("vivace_{label}_{nanos}.vivace.json"))
    }

    #[test]
    fn save_then_open_round_trips_contents() {
        let path = temp_path("roundtrip");
        let path_str = path.to_string_lossy().to_string();
        let json = r#"{"schemaVersion":1,"scene":{}}"#;

        save_project(path_str.clone(), json.to_string()).expect("save should succeed");
        let read_back = open_project(path_str).expect("open should succeed");

        assert_eq!(read_back, json);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn open_missing_file_returns_typed_error_naming_file() {
        let path = temp_path("missing");
        let path_str = path.to_string_lossy().to_string();

        let err = open_project(path_str.clone()).expect_err("missing file should error");

        assert!(matches!(err.code, ShellErrorCode::ProjectReadFailed));
        assert_eq!(err.resource, path_str);
        assert!(!err.message.is_empty());
    }

    #[test]
    fn save_to_unwritable_path_returns_typed_error() {
        // A path whose parent directory does not exist cannot be written.
        let bad_path = std::env::temp_dir()
            .join("vivace_nonexistent_dir_xyz")
            .join("project.vivace.json");
        let bad_path_str = bad_path.to_string_lossy().to_string();

        let err = save_project(bad_path_str.clone(), "{}".to_string())
            .expect_err("write to missing dir should error");

        assert!(matches!(err.code, ShellErrorCode::ProjectWriteFailed));
        assert_eq!(err.resource, bad_path_str);
    }

    #[test]
    fn shell_error_serializes_with_camel_case_fields() {
        let err = ShellError::new(ShellErrorCode::ResourceNotFound, "locales/en.json", "boom");
        let json = serde_json::to_value(&err).expect("ShellError should serialize");

        assert_eq!(json["code"], "resource_not_found");
        assert_eq!(json["resource"], "locales/en.json");
        assert_eq!(json["message"], "boom");
    }

    #[test]
    fn check_resource_at_succeeds_for_existing_readable_file() {
        let path = temp_path("present_resource");
        std::fs::write(&path, "{}").expect("write temp resource");

        let result = check_resource_at("resources/locales/en.json", &path);

        assert!(result.is_ok());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn check_resource_at_errors_naming_resource_when_missing() {
        // A path that does not exist stands in for a missing bundled resource.
        let path = temp_path("missing_resource");
        assert!(!path.exists());

        let err = check_resource_at("resources/ffmpeg/sidecar.json", &path)
            .expect_err("missing resource should error");

        // The error must name the offending bundle-relative resource (Req 1.6).
        assert!(matches!(err.code, ShellErrorCode::ResourceNotFound));
        assert_eq!(err.resource, "resources/ffmpeg/sidecar.json");
    }

    #[test]
    fn check_resource_at_errors_when_path_is_a_directory() {
        // A directory in place of a file is "unreadable" as a resource file:
        // it exists, so the open attempt is what surfaces the failure.
        let dir = std::env::temp_dir().join(format!(
            "vivace_dir_resource_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).expect("create temp dir");

        let err = check_resource_at("resources/fonts/fonts.json", &dir)
            .expect_err("directory should not satisfy a file resource");

        assert!(matches!(err.code, ShellErrorCode::ResourceUnreadable));
        assert_eq!(err.resource, "resources/fonts/fonts.json");
        let _ = std::fs::remove_dir(&dir);
    }

    #[test]
    fn required_startup_resources_cover_locales_fonts_and_ffmpeg() {
        // The required-resource set must cover the three categories named by the
        // design's startup sequence (Req 1.4): locale bundles, fonts, FFmpeg.
        let has = |needle: &str| {
            REQUIRED_STARTUP_RESOURCES
                .iter()
                .any(|r| r.contains(needle))
        };
        assert!(has("locales/en.json"), "en locale bundle is required");
        assert!(has("locales/es.json"), "es locale bundle is required");
        assert!(has("fonts/"), "a bundled font resource is required");
        assert!(has("ffmpeg/"), "FFmpeg sidecar metadata is required");
    }

    #[test]
    fn startup_error_surfaces_localizable_resource_name() {
        // Simulates the halt path: the first failing required resource produces
        // a typed error whose `resource` the WebView pairs with the
        // `error.startup.resourceUnreadable` text key to localize the message.
        let missing = temp_path("startup_missing");
        let err = check_resource_at(REQUIRED_STARTUP_RESOURCES[0], &missing)
            .expect_err("missing required resource should halt startup");

        assert_eq!(err.resource, REQUIRED_STARTUP_RESOURCES[0]);
        assert!(matches!(
            err.code,
            ShellErrorCode::ResourceNotFound | ShellErrorCode::ResourceUnreadable
        ));
    }

    // --- Encoding pipeline (task 17.3) ---------------------------------------

    fn opts(container: &str) -> EncodeOptions {
        EncodeOptions {
            container: container.to_string(),
            width: 1920,
            height: 1080,
            fps: 60,
            output_path: "/tmp/out.video".to_string(),
        }
    }

    /// True if `args` contains the consecutive pair `[a, b]`.
    fn has_pair(args: &[String], a: &str, b: &str) -> bool {
        args.windows(2).any(|w| w[0] == a && w[1] == b)
    }

    #[test]
    fn expected_frame_len_is_width_times_height_times_four() {
        assert_eq!(expected_frame_len(1920, 1080), 1920 * 1080 * 4);
        assert_eq!(expected_frame_len(1080, 1920), 1080 * 1920 * 4);
        assert_eq!(expected_frame_len(0, 0), 0);
    }

    #[test]
    fn expected_frame_len_does_not_overflow_for_large_resolutions() {
        // 7680x4320 (8K) * 4 exceeds u32, so usize math is required.
        assert_eq!(expected_frame_len(7680, 4320), 7680usize * 4320 * 4);
    }

    #[test]
    fn mp4_uses_libx264_and_yuv420p() {
        let args = build_ffmpeg_args(&opts("mp4")).expect("mp4 args");
        assert!(has_pair(&args, "-c:v", "libx264"));
        assert!(has_pair(&args, "-pix_fmt", "yuv420p"));
        assert!(has_pair(&args, "-f", "mp4"));
        assert_eq!(args.last().map(String::as_str), Some("/tmp/out.video"));
    }

    #[test]
    fn webm_uses_libvpx_vp9() {
        let args = build_ffmpeg_args(&opts("webm")).expect("webm args");
        assert!(has_pair(&args, "-c:v", "libvpx-vp9"));
        assert!(has_pair(&args, "-f", "webm"));
    }

    #[test]
    fn input_is_rawvideo_rgba_at_resolution_and_fps() {
        // Req 11.1/11.2: frames are fed as raw RGBA at the format's size and fps.
        let args = build_ffmpeg_args(&opts("mp4")).expect("args");
        assert!(has_pair(&args, "-f", "rawvideo"));
        assert!(has_pair(&args, "-pixel_format", "rgba"));
        assert!(has_pair(&args, "-video_size", "1920x1080"));
        assert!(has_pair(&args, "-framerate", "60"));
        assert!(has_pair(&args, "-i", "pipe:0"));
    }

    #[test]
    fn unsupported_container_is_typed_error() {
        let err = build_ffmpeg_args(&opts("avi")).expect_err("avi is unsupported");
        assert!(matches!(err.code, ShellErrorCode::EncoderUnsupportedFormat));
        assert_eq!(err.resource, "avi");
    }

    #[test]
    fn zero_exit_code_is_success_other_codes_are_failure() {
        assert!(matches!(outcome_for(Some(0), String::new()), EncodeOutcome::Success));
        assert!(matches!(
            outcome_for(Some(1), "boom".into()),
            EncodeOutcome::Failure { .. }
        ));
        // A signal kill reports no code and must be treated as a failure (Req 11.8).
        assert!(matches!(
            outcome_for(None, String::new()),
            EncodeOutcome::Failure { code: None, .. }
        ));
    }

    #[test]
    fn append_bounded_keeps_recent_output_within_limit() {
        let mut tail = String::new();
        for i in 0..5000 {
            append_bounded(&mut tail, &format!("line {i}"));
        }
        assert!(tail.len() <= STDERR_TAIL_LIMIT);
        // The most recent line is retained at the end.
        assert!(tail.ends_with("line 4999"));
    }

    #[test]
    fn encoder_error_codes_serialize_as_snake_case() {
        let err = ShellError::new(ShellErrorCode::EncoderFailed, "/tmp/out.mp4", "exit 1");
        let json = serde_json::to_value(&err).expect("serialize");
        assert_eq!(json["code"], "encoder_failed");
        assert_eq!(json["resource"], "/tmp/out.mp4");
    }

    // --- Startup & resource-error integration (task 16.3) -------------------
    //
    // These exercise the pure resource-verification helper (`check_resource_at`)
    // against a real, hermetic temp bundle laid out exactly like the bundle's
    // resource directory, plus an in-test mirror of
    // `verify_required_startup_resources` that iterates
    // `REQUIRED_STARTUP_RESOURCES`. The full startup wiring (resolving paths via
    // a `tauri::AppHandle` and aborting `setup`) is covered by the CI build that
    // compiles and runs the Tauri shell; constructing a headless `AppHandle`
    // here would add no coverage over the helper these tests target.

    /// A unique temporary directory path (no external dependency), mirroring the
    /// `temp_path` helper used by the persistence tests.
    fn unique_temp_dir(label: &str) -> std::path::PathBuf {
        use std::time::{SystemTime, UNIX_EPOCH};
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("vivace_{label}_{nanos}"))
    }

    /// In-test mirror of `verify_required_startup_resources`: resolves every
    /// required resource against `root` and confirms it is present and readable,
    /// returning the first failure as a typed error (Req 1.6, 1.7).
    fn verify_all_required_at(root: &std::path::Path) -> Result<(), ShellError> {
        for &rel_path in REQUIRED_STARTUP_RESOURCES {
            let resolved = root.join(rel_path);
            check_resource_at(rel_path, &resolved)?;
        }
        Ok(())
    }

    #[test]
    fn startup_succeeds_when_every_required_resource_is_present_and_readable() {
        // Req 1.2: startup uses only local bundled resources (no install/network).
        // A complete, readable bundle verifies successfully so the GUI is shown.
        let root = unique_temp_dir("startup_valid_bundle");

        for &rel_path in REQUIRED_STARTUP_RESOURCES {
            let resolved = root.join(rel_path);
            if let Some(parent) = resolved.parent() {
                std::fs::create_dir_all(parent).expect("create resource parent dirs");
            }
            std::fs::write(&resolved, b"{}").expect("write required resource");
            // Each resource individually passes the present-and-readable check.
            assert!(
                check_resource_at(rel_path, &resolved).is_ok(),
                "expected '{rel_path}' to verify as readable"
            );
        }

        // The whole-bundle verification (the startup gate) succeeds.
        assert!(verify_all_required_at(&root).is_ok());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn startup_halts_naming_resource_when_a_required_resource_is_missing() {
        // Req 1.6/1.7: a missing required resource halts startup with a typed
        // error that names the offending bundle-relative resource so the WebView
        // can localize a resource-identifying message.
        let root = unique_temp_dir("startup_missing_bundle");

        // Create every required resource except the last one.
        let omitted = *REQUIRED_STARTUP_RESOURCES
            .last()
            .expect("at least one required startup resource");
        for &rel_path in REQUIRED_STARTUP_RESOURCES {
            if rel_path == omitted {
                continue;
            }
            let resolved = root.join(rel_path);
            if let Some(parent) = resolved.parent() {
                std::fs::create_dir_all(parent).expect("create resource parent dirs");
            }
            std::fs::write(&resolved, b"{}").expect("write required resource");
        }

        // Whole-bundle verification fails, naming the omitted resource.
        let err = verify_all_required_at(&root).expect_err("missing resource must halt startup");
        assert!(matches!(err.code, ShellErrorCode::ResourceNotFound));
        assert_eq!(err.resource, omitted);

        // The helper reports the same code/resource when called against the
        // missing path directly (the localized halt path, Req 1.6).
        let direct = check_resource_at(omitted, &root.join(omitted))
            .expect_err("missing resource path should error");
        assert!(matches!(direct.code, ShellErrorCode::ResourceNotFound));
        assert_eq!(direct.resource, omitted);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn startup_halts_with_unreadable_code_when_a_required_resource_cannot_be_read() {
        // Req 1.6/1.7: a present-but-unreadable required resource halts startup
        // with `ResourceUnreadable`, naming the resource. The reliable mechanism
        // for "exists but cannot be opened" is platform-specific:
        //   * Unix: `File::open` on a *directory* succeeds, so we instead revoke
        //     read permission on a real file (the genuine unreadable case).
        //   * Windows: `File::open` on a directory fails, so we replace the file
        //     with a directory where a file is expected.
        let root = unique_temp_dir("startup_unreadable_bundle");
        for &rel_path in REQUIRED_STARTUP_RESOURCES {
            let resolved = root.join(rel_path);
            if let Some(parent) = resolved.parent() {
                std::fs::create_dir_all(parent).expect("create resource parent dirs");
            }
            std::fs::write(&resolved, b"{}").expect("write required resource");
        }

        let target_rel = REQUIRED_STARTUP_RESOURCES[0];
        let target = root.join(target_rel);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mut perms = std::fs::metadata(&target).unwrap().permissions();
            perms.set_mode(0o000);
            std::fs::set_permissions(&target, perms).expect("revoke read permission");

            match check_resource_at(target_rel, &target) {
                Err(err) => {
                    assert!(matches!(err.code, ShellErrorCode::ResourceUnreadable));
                    assert_eq!(err.resource, target_rel);
                }
                // A root test-runner bypasses permission bits, so a 0o000 file is
                // still readable. CI runs as a non-root user where the Err path
                // holds; we avoid failing the suite in the uncommon root case.
                Ok(()) => eprintln!("unreadable assertion skipped: file readable at 0o000"),
            }

            // Restore permissions so the temp tree can be removed.
            let mut perms = std::fs::metadata(&target).unwrap().permissions();
            perms.set_mode(0o644);
            let _ = std::fs::set_permissions(&target, perms);
        }

        #[cfg(windows)]
        {
            std::fs::remove_file(&target).expect("remove file to replace with a directory");
            std::fs::create_dir_all(&target).expect("create directory where a file is expected");

            let err = check_resource_at(target_rel, &target)
                .expect_err("a directory in place of a file is unreadable on Windows");
            assert!(matches!(err.code, ShellErrorCode::ResourceUnreadable));
            assert_eq!(err.resource, target_rel);
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    // --- FFmpeg encoding integration (task 17.5) ----------------------------
    //
    // A real FFmpeg process cannot be spawned in this environment, so per the
    // design's Testing Strategy these assert the deterministic encoder contract
    // that the end-to-end probe builds on: the argument list FFmpeg is invoked
    // with (resolution, frame rate, pixel format, codec/muxer chain) and the
    // exit-status -> outcome mapping. The `#[ignore]`d test below documents the
    // true end-to-end probe so the default `cargo test` stays hermetic.

    /// Builds `EncodeOptions` for an arbitrary resolution/fps/destination.
    fn opts_for(
        container: &str,
        width: u32,
        height: u32,
        fps: u32,
        output_path: &str,
    ) -> EncodeOptions {
        EncodeOptions {
            container: container.to_string(),
            width,
            height,
            fps,
            output_path: output_path.to_string(),
        }
    }

    #[test]
    fn ffmpeg_args_reflect_each_builtin_output_format_resolution_and_fps() {
        // Req 11.2: the encoder produces a file at the selected Output_Format
        // resolution and frame rate. The raw-input declaration must echo each of
        // the three built-in formats' size and fps (1920x1080@60, 1080x1920@30,
        // 1080x1080@30), and the destination path is always the final argument.
        let cases = [
            ("mp4", 1920u32, 1080u32, 60u32),
            ("webm", 1080, 1920, 30),
            ("mp4", 1080, 1080, 30),
        ];
        for (container, w, h, fps) in cases {
            let out = format!("/tmp/out.{container}");
            let args = build_ffmpeg_args(&opts_for(container, w, h, fps, &out))
                .expect("args for a supported container");

            assert!(has_pair(&args, "-pixel_format", "rgba"), "rgba input in {args:?}");
            assert!(
                has_pair(&args, "-video_size", &format!("{w}x{h}")),
                "expected -video_size {w}x{h} in {args:?}"
            );
            assert!(
                has_pair(&args, "-framerate", &fps.to_string()),
                "expected -framerate {fps} in {args:?}"
            );
            assert_eq!(args.last().map(String::as_str), Some(out.as_str()));
        }
    }

    #[test]
    fn mp4_output_chain_is_h264_yuv420p_faststart_mp4_muxer() {
        // Req 11.4 (mp4): H.264 + yuv420p for compatibility, +faststart so the
        // moov atom is front-loaded, muxed as mp4 with the path written last.
        let out = "/tmp/scene.mp4";
        let args = build_ffmpeg_args(&opts_for("mp4", 1920, 1080, 60, out)).expect("mp4 args");
        assert!(has_pair(&args, "-c:v", "libx264"));
        assert!(has_pair(&args, "-pix_fmt", "yuv420p"));
        assert!(has_pair(&args, "-movflags", "+faststart"));
        assert!(has_pair(&args, "-f", "mp4"));
        assert_eq!(args.last().map(String::as_str), Some(out));
    }

    #[test]
    fn webm_output_chain_is_vp9_yuv420p_webm_muxer() {
        // Req 11.4 (webm): VP9 + yuv420p, muxed as webm with the path written last.
        let out = "/tmp/scene.webm";
        let args = build_ffmpeg_args(&opts_for("webm", 1080, 1920, 30, out)).expect("webm args");
        assert!(has_pair(&args, "-c:v", "libvpx-vp9"));
        assert!(has_pair(&args, "-pix_fmt", "yuv420p"));
        assert!(has_pair(&args, "-f", "webm"));
        assert_eq!(args.last().map(String::as_str), Some(out));
    }

    #[test]
    fn output_args_rejects_mov_and_garbage_with_unsupported_format_error() {
        // Req 11.4 negative: only mp4/webm are supported. Any other value
        // (including a near-miss like "mov" or stray casing/whitespace) is a
        // typed, localizable error naming the offending container.
        for bad in ["mov", "mkv", "avi", "", "MP4", "webm "] {
            let err =
                output_args(bad, "/tmp/out.bin").expect_err("unsupported container must error");
            assert!(
                matches!(err.code, ShellErrorCode::EncoderUnsupportedFormat),
                "expected EncoderUnsupportedFormat for {bad:?}"
            );
            assert_eq!(err.resource, bad);
        }
    }

    #[test]
    fn supported_containers_place_output_path_last() {
        // Both supported containers write the destination path as the final arg
        // so the muxer outputs exactly where the export flow expects.
        let mp4 = output_args("mp4", "/tmp/a.mp4").expect("mp4 ok");
        assert_eq!(mp4.last().map(String::as_str), Some("/tmp/a.mp4"));
        let webm = output_args("webm", "/tmp/b.webm").expect("webm ok");
        assert_eq!(webm.last().map(String::as_str), Some("/tmp/b.webm"));
    }

    #[test]
    fn outcome_for_maps_exit_status_to_terminal_outcome_with_detail() {
        // Req 11.8: a zero exit is success; a non-zero exit OR a signal-kill
        // (no exit code) is a failure that carries the code and stderr detail so
        // the WebView can report a localized failure message (and no path).
        assert!(matches!(
            outcome_for(Some(0), "ignored".to_string()),
            EncodeOutcome::Success
        ));

        match outcome_for(Some(3), "ffmpeg: invalid argument".to_string()) {
            EncodeOutcome::Failure { code, detail } => {
                assert_eq!(code, Some(3));
                assert_eq!(detail, "ffmpeg: invalid argument");
            }
            EncodeOutcome::Success => panic!("a non-zero exit must be a failure"),
        }

        match outcome_for(None, "terminated by signal".to_string()) {
            EncodeOutcome::Failure { code, detail } => {
                assert_eq!(code, None);
                assert_eq!(detail, "terminated by signal");
            }
            EncodeOutcome::Success => panic!("a signal kill (no code) must be a failure"),
        }
    }

    #[test]
    fn expected_frame_len_matches_builtin_format_resolutions() {
        // The RGBA byte length used to validate inbound frames must match each
        // built-in format's resolution (width * height * 4 bytes per pixel).
        assert_eq!(expected_frame_len(1080, 1080), 1080 * 1080 * 4);
        assert_eq!(expected_frame_len(2, 3), 24);
    }

    #[test]
    #[ignore = "needs a real ffmpeg/ffprobe; run with `cargo test -- --ignored`"]
    fn end_to_end_ffmpeg_probe_documentation() {
        // Documents how to exercise the encoder against a REAL FFmpeg end-to-end
        // (the packaged-bundle integration path, Req 11.2/11.4/11.8). Kept
        // `#[ignore]`d so the default `cargo test` stays hermetic — no process is
        // spawned here.
        //
        // Manual procedure (with `ffmpeg` / `ffprobe` available):
        //   1. let opts = EncodeOptions { container: "mp4".into(), width: 320,
        //      height: 240, fps: 30, output_path: "<tmp>/probe.mp4".into() };
        //   2. let args = build_ffmpeg_args(&opts).unwrap();
        //   3. Spawn ffmpeg with `args`; write `frame_count` RGBA frames, each
        //      `expected_frame_len(320, 240)` bytes, to its stdin, then close it.
        //   4. Assert a clean exit: outcome_for(Some(0), tail) == Success.
        //   5. Run `ffprobe -show_streams <out>` and assert width=320, height=240,
        //      avg_frame_rate=30/1, and nb_frames == round(duration * fps).
        //   6. For the failure path (Req 11.8), feed a truncated stream / kill the
        //      process and assert outcome_for(code, tail) is Failure (no path).
    }
}
