import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";
import { createRequire } from "node:module";

// Tauri expects a fixed dev server port and ignores src-tauri when watching.
const host = process.env.TAURI_DEV_HOST;

// Build-time version fallback for the GUI's version display when no Tauri
// backend is available (dev server / tests). Read from package.json so it stays
// in lockstep with the published version; the authoritative runtime source is
// the Rust `app_version` IPC command (see src/gui/version-provider.ts).
const pkg = createRequire(import.meta.url)("./package.json") as { version: string };

// https://vitejs.dev/config/
export default defineConfig({
  // Prevent Vite from obscuring Rust errors.
  clearScreen: false,
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(pkg.version),
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // Tell Vite to ignore watching `src-tauri`.
      ignored: ["**/src-tauri/**"],
    },
  },
  resolve: {
    alias: {
      "@core": fileURLToPath(new URL("./src/core", import.meta.url)),
      "@engine": fileURLToPath(new URL("./src/engine", import.meta.url)),
      "@animation": fileURLToPath(new URL("./src/animation", import.meta.url)),
      "@render": fileURLToPath(new URL("./src/render", import.meta.url)),
      "@l10n": fileURLToPath(new URL("./src/l10n", import.meta.url)),
      "@persistence": fileURLToPath(new URL("./src/persistence", import.meta.url)),
      "@encoding": fileURLToPath(new URL("./src/encoding", import.meta.url)),
      "@gui": fileURLToPath(new URL("./src/gui", import.meta.url)),
    },
  },
});
