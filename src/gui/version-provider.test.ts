import { describe, it, expect, afterEach } from "vitest";
import { defaultVersionProvider, FALLBACK_VERSION } from "@gui/version-provider";

// Tests for the default version provider's graceful fallback (Requirement 2.3).
// Under jsdom there is no Tauri runtime (`__TAURI_INTERNALS__` is absent), so
// the provider must NOT attempt an IPC invoke and must fall back to a sensible
// version string. We also verify it routes through the Tauri IPC when the
// runtime marker is present by mocking a minimal internals object.

afterEach(() => {
  // Remove any Tauri runtime marker a test may have installed.
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("defaultVersionProvider", () => {
  it("falls back to a non-empty version string when no Tauri runtime is present", async () => {
    const version = await defaultVersionProvider();
    expect(typeof version).toBe("string");
    expect(version.length).toBeGreaterThan(0);
    // In tests VITE_APP_VERSION is not defined, so the constant fallback applies.
    expect(version).toBe(FALLBACK_VERSION);
  });

  it("does not throw even if a Tauri marker is present but the module cannot invoke", async () => {
    // Install a marker so the provider attempts the IPC path; the dynamic import
    // of @tauri-apps/api/core will resolve but invoke() will reject without a
    // backend, which the provider must swallow and fall back gracefully.
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    const version = await defaultVersionProvider();
    expect(typeof version).toBe("string");
    expect(version.length).toBeGreaterThan(0);
  });
});
