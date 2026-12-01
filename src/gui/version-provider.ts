// Version provider for the Authoring GUI.
//
// The GUI displays the release semantic version (Requirement 2.3). The
// authoritative source is the Rust `app_version` IPC command, reached through
// `@tauri-apps/api`. Because the engine + GUI also run under the Vite dev
// server and in jsdom tests — neither of which has a Tauri backend — the
// default provider degrades gracefully: when the Tauri IPC is unavailable it
// falls back to the build-time version injected by Vite (`import.meta.env`), or
// a constant.
//
// A `VersionProvider` is an async function returning a version string; the GUI
// accepts an injected provider so tests can supply a deterministic value
// without a live runtime, and main.ts wires the real Tauri-backed default.

/**
 * Resolves the application's release semantic version for display.
 *
 * Returns a `MAJOR.MINOR.PATCH` string. Implementations should never throw:
 * a backend-less environment must still yield a sensible fallback so the GUI
 * always shows a version label (Requirement 2.3).
 */
export type VersionProvider = () => Promise<string>;

/** Version reported when no better source is available. */
export const FALLBACK_VERSION = "0.0.0";

/**
 * Read the build-time version Vite injects from `package.json` (configured in
 * `vite.config.ts` via `define`), or `undefined` when it is not present (e.g.
 * a plain Node/test context). Guarded so it is safe under any bundler.
 */
function buildTimeVersion(): string | undefined {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const version = env?.VITE_APP_VERSION;
    return typeof version === "string" && version.length > 0 ? version : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether the Tauri IPC bridge is present on `window`. Tauri injects
 * `__TAURI_INTERNALS__` into the WebView; its absence means we are running under
 * the dev server or tests, so we must not attempt an `invoke`.
 */
function hasTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

/**
 * The default {@link VersionProvider}.
 *
 * When running under Tauri, dynamically imports `@tauri-apps/api/core` and
 * invokes the Rust `app_version` command (Requirement 2.3). Otherwise — or if
 * the invoke fails for any reason — falls back to the build-time version, then
 * to {@link FALLBACK_VERSION}. The dynamic import keeps `@tauri-apps/api` off
 * the synchronous startup path and avoids referencing it when no backend exists.
 */
export const defaultVersionProvider: VersionProvider = async () => {
  if (hasTauriRuntime()) {
    try {
      const core = await import("@tauri-apps/api/core");
      const version = await core.invoke<string>("app_version");
      if (typeof version === "string" && version.length > 0) {
        return version;
      }
    } catch {
      // Fall through to the build-time/constant fallback below.
    }
  }
  return buildTimeVersion() ?? FALLBACK_VERSION;
};
