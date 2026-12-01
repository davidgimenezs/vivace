// WebView entry point for the Vivace Authoring GUI.
//
// Mounts the Authoring GUI (task 18) into the `#app` host with the default
// production wiring: a real `Canvas2DRenderer` over the preview canvas (the
// same renderer class the export pipeline uses) and the Tauri-backed version
// provider (which reads the Rust `app_version` IPC command, falling back to a
// build-time/constant version off-Tauri). The GUI itself accepts these as
// injected dependencies; here we simply rely on its production defaults.

import "./styles.css";
import { AuthoringGui } from "@gui/index";

function mount(): void {
  const host = document.getElementById("app");
  if (!host) return;
  // Default dependencies (real Canvas2DRenderer + Tauri app_version provider)
  // are supplied by AuthoringGui; no overrides needed for the production shell.
  new AuthoringGui().mount(host);
}

mount();
