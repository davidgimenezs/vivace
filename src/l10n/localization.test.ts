import { describe, it, expect } from "vitest";
import {
  LocalizationService,
  FALLBACK_LOCALE,
  WARNING_UNSUPPORTED_LOCALE,
  WARNING_MISSING_KEY,
  type LocaleBundle,
} from "@l10n/index";

// Unit tests for the Localization Service's warning paths (Requirements 3.6,
// 3.7). These cover the two documented warning scenarios with concrete
// examples: an unsupported requested locale, and a text key absent from both
// the active and English bundles.

describe("LocalizationService — unsupported-locale warning (Req 3.7)", () => {
  it("falls back to English and records a warning naming the requested locale", () => {
    const service = new LocalizationService();

    service.setLocale("fr");

    // The active locale stays English; the unsupported request is not applied.
    expect(service.locale()).toBe(FALLBACK_LOCALE);
    expect(service.locale()).toBe("en");

    // Exactly one warning is recorded: a localized unsupported-locale warning
    // whose params identify the requested locale.
    const warnings = service.warnings();
    expect(warnings).toHaveLength(1);
    expect(warnings[0].key).toBe(WARNING_UNSUPPORTED_LOCALE);
    expect(warnings[0].params?.locale).toBe("fr");
  });

  it("applies a supported locale without recording a warning", () => {
    const service = new LocalizationService();

    service.setLocale("es");

    expect(service.locale()).toBe("es");
    expect(service.warnings()).toHaveLength(0);
  });

  it("records the recorded warning as localizable display text via t()", () => {
    const service = new LocalizationService();

    service.setLocale("xx");

    // The warning is itself a LocalizedError that resolves through t(): the
    // built-in en bundle interpolates the requested locale into the message.
    const warning = service.warnings()[0];
    const message = service.t(warning.key, warning.params);
    expect(message).toContain("xx");
    expect(message).not.toBe(warning.key);
  });
});

describe("LocalizationService — missing-key warning (Req 3.6)", () => {
  it("returns the key identifier and records a warning when a key is absent from both bundles", () => {
    // Controlled bundles: "present.key" exists in English only; the queried
    // key exists in neither bundle.
    const en: LocaleBundle = { "present.key": "Present" };
    const es: LocaleBundle = {};
    const service = new LocalizationService({ en, es });

    const missingKey = "totally.missing.key";
    const resolved = service.t(missingKey);

    // The literal key identifier is displayed in place of the text.
    expect(resolved).toBe(missingKey);

    // Exactly one warning is recorded: a localized missing-key warning whose
    // params identify the missing key.
    const warnings = service.warnings();
    expect(warnings).toHaveLength(1);
    expect(warnings[0].key).toBe(WARNING_MISSING_KEY);
    expect(warnings[0].params?.key).toBe(missingKey);
  });

  it("does not record a missing-key warning when the key resolves via English fallback", () => {
    const en: LocaleBundle = { "present.key": "Present" };
    const es: LocaleBundle = {};
    const service = new LocalizationService({ en, es });

    service.setLocale("es");
    // Absent from the active (es) bundle but present in English -> resolves to
    // the English value with no missing-key warning.
    expect(service.t("present.key")).toBe("Present");
    expect(
      service.warnings().filter((w) => w.key === WARNING_MISSING_KEY),
    ).toHaveLength(0);
  });

  it("clearWarnings empties the recorded warning log", () => {
    const service = new LocalizationService({ en: {}, es: {} });

    service.t("a.missing.key");
    expect(service.warnings()).toHaveLength(1);

    service.clearWarnings();
    expect(service.warnings()).toHaveLength(0);
  });
});
