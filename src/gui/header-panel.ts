// Header panel: title, version, CPF attribution, format selector, locale picker.
//
// Covers Requirements 13.4 (format selector), 2.3 (release version display),
// 3.4/15.5 (CPF attribution and a locale picker that re-renders all visible
// text without restart), and 3.5 (every string resolved through the
// localization service). The version is supplied asynchronously by the injected
// version provider and rendered through the `app.version` key once resolved.

import { BUILTIN_FORMATS } from "@engine/index";
import type { GuiController } from "./controller";
import { el, option } from "./dom";
import { SUPPORTED_LOCALES } from "@l10n/index";

/** The application header: branding, version, attribution, format + locale. */
export class HeaderPanel {
  readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly attribution: HTMLElement;
  private readonly versionLabel: HTMLElement;
  private readonly formatLabel: HTMLElement;
  private readonly formatSelect: HTMLSelectElement;
  private readonly localeLabel: HTMLElement;
  private readonly localeSelect: HTMLSelectElement;

  /** The resolved release version, or `null` until the provider resolves. */
  private version: string | null = null;

  constructor(private readonly controller: GuiController) {
    this.title = el("h1", { class: "vv-header__title" });
    this.attribution = el("span", { class: "vv-header__attribution", dataset: { role: "attribution" } });
    this.versionLabel = el("span", { class: "vv-header__version", dataset: { role: "version" } });

    this.formatLabel = el("span", { class: "vv-header__label" });
    this.formatSelect = el("select", { class: "vv-header__format", dataset: { role: "format" } });
    for (const fmt of BUILTIN_FORMATS) {
      this.formatSelect.append(
        option(fmt.id, fmt.id, fmt.id === this.controller.engine.getScene().activeFormatId),
      );
    }
    this.formatSelect.addEventListener("change", () => {
      this.controller.setFormat(this.formatSelect.value);
    });

    this.localeLabel = el("span", { class: "vv-header__label" });
    this.localeSelect = el("select", { class: "vv-header__locale", dataset: { role: "locale" } });
    for (const locale of SUPPORTED_LOCALES) {
      this.localeSelect.append(
        option(locale, locale, locale === this.controller.localization.locale()),
      );
    }
    this.localeSelect.addEventListener("change", () => {
      this.controller.setLocale(this.localeSelect.value);
    });

    this.root = el("header", { class: "vv-header" }, [
      el("div", { class: "vv-header__brand" }, [this.title, this.attribution, this.versionLabel]),
      el("div", { class: "vv-header__controls" }, [
        el("label", { class: "vv-header__field" }, [this.formatLabel, this.formatSelect]),
        el("label", { class: "vv-header__field" }, [this.localeLabel, this.localeSelect]),
      ]),
    ]);

    this.refresh();
  }

  /** Set the resolved release version and refresh the version label. */
  setVersion(version: string): void {
    this.version = version;
    this.refresh();
  }

  /** Re-resolve all header text and reflect the active format/locale. */
  refresh(): void {
    const t = this.controller.t.bind(this.controller);
    this.title.textContent = t("app.title");
    this.attribution.textContent = t("app.attribution");
    this.versionLabel.textContent =
      this.version === null ? "" : t("app.version", { version: this.version });
    this.formatLabel.textContent = t("gui.format.label");
    this.localeLabel.textContent = t("gui.locale.label");

    this.formatSelect.value = this.controller.engine.getScene().activeFormatId;
    this.localeSelect.value = this.controller.localization.locale();
  }
}
