import { defineConfig } from "vitest/config";
import { fileURLToPath, URL } from "node:url";

// https://vitest.dev/config/
export default defineConfig({
  test: {
    globals: true,
    // jsdom provides a DOM (canvas, OffscreenCanvas shims) for renderer/GUI tests.
    environment: "jsdom",
    include: ["src/**/*.{test,spec}.ts"],
    // Property-based tests (fast-check) can run many iterations; allow headroom.
    testTimeout: 30_000,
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
