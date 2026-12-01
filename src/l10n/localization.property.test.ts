import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  LocalizationService,
  SUPPORTED_LOCALES,
  FALLBACK_LOCALE,
  WARNING_UNSUPPORTED_LOCALE,
  WARNING_MISSING_KEY,
  isSupportedLocale,
  type LocaleBundle,
} from "@l10n/index";

// Property-based test for the Localization Service (Property 24 in design.md
// "Correctness Properties"). It builds a LocalizationService over controlled
// bundles — a full "en" bundle and a deliberately partial "es" bundle — so the
// generated text keys fall into three regimes: present in the active locale
// (es), present only in English, or absent from both. The test then exercises
// both clauses of Property 24: the active-locale-selection rule (supported
// requests stick, unsupported requests fall back to English with a recorded
// warning) and the active → English → key-identifier resolution chain.

/** A role describing where a generated key lives across the two bundles. */
type KeyRole = "both" | "enOnly" | "absent";

interface KeySpec {
  key: string;
  base: string;
  role: KeyRole;
}

// English and Spanish values for a key are tagged with distinct prefixes so the
// resolution chain can be asserted concretely: an "es|"-prefixed result proves
// the active (Spanish) string was chosen, an "en|"-prefixed result proves the
// English fallback was chosen.
const enValueOf = (base: string): string => `en|${base}`;
const esValueOf = (base: string): string => `es|${base}`;

// A set of distinct text keys, each with a base value and a placement role.
const keySpecs: fc.Arbitrary<KeySpec[]> = fc.uniqueArray(
  fc.record({
    key: fc.string({ minLength: 1 }),
    base: fc.string(),
    role: fc.constantFrom<KeyRole>("both", "enOnly", "absent"),
  }),
  { selector: (spec) => spec.key, minLength: 1, maxLength: 20 },
);

// A requested locale: mostly drawn from the supported set (so the active(es) →
// en → key chain is exercised often), sometimes an arbitrary string (which is
// usually unsupported, exercising the English fallback + warning clause).
const requestedLocale: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...SUPPORTED_LOCALES) },
  { weight: 2, arbitrary: fc.string() },
);

describe("LocalizationService — property-based", () => {
  // Feature: vivace-core, Property 24: For any requested locale string and any text key, the active locale is set to the requested locale when it is in the supported set {en, es} and to English otherwise; and resolving a key returns the active-locale string when present, otherwise the English string when present, otherwise the key identifier itself.
  // Validates: Requirements 3.3, 3.6, 3.7
  it("Property 24: localization resolution and fallback chain", () => {
    fc.assert(
      fc.property(keySpecs, requestedLocale, (specs, requested) => {
        // Build the controlled bundles from the generated key specs. Use
        // null-prototype objects (not `{}`) so that *any* generated key becomes
        // a real OWN property — this mirrors how the real bundles are loaded via
        // JSON.parse(en.json/es.json), where `defineProperty` semantics create
        // own properties even for dunder-like keys ("__proto__", "constructor",
        // "prototype"). A plain `{}` would route `bundle["__proto__"] = value`
        // through Object.prototype's `__proto__` accessor setter, which silently
        // ignores string values and never stores the key, diverging from the
        // JSON-loaded behavior the implementation is designed against.
        const en: LocaleBundle = Object.create(null) as LocaleBundle;
        const es: LocaleBundle = Object.create(null) as LocaleBundle;
        for (const { key, base, role } of specs) {
          if (role === "both") {
            en[key] = enValueOf(base);
            es[key] = esValueOf(base);
          } else if (role === "enOnly") {
            en[key] = enValueOf(base);
          }
          // role === "absent": present in neither bundle.
        }

        const service = new LocalizationService({ en, es });

        // Clause 1: active-locale selection.
        const supported = isSupportedLocale(requested);
        service.setLocale(requested);
        const active = service.locale();

        if (supported) {
          // A supported request becomes active and records no warning.
          expect(active).toBe(requested);
          expect(service.warnings()).toHaveLength(0);
        } else {
          // An unsupported request falls back to English and records a
          // localized warning identifying the requested unsupported locale.
          expect(active).toBe(FALLBACK_LOCALE);
          const hasUnsupportedWarning = service
            .warnings()
            .some(
              (w) =>
                w.key === WARNING_UNSUPPORTED_LOCALE &&
                w.params?.locale === requested,
            );
          expect(hasUnsupportedWarning).toBe(true);
        }

        // Isolate the missing-key warnings recorded by the resolution step.
        service.clearWarnings();

        // Clause 2: the active → English → key-identifier resolution chain.
        const expectedMissing = new Set<string>();
        for (const { key, base, role } of specs) {
          const inActiveEs = active === "es" && role === "both";
          const inEnglish = role === "both" || role === "enOnly";

          let expected: string;
          if (inActiveEs) {
            // Present in the active (Spanish) bundle -> active value wins.
            expected = esValueOf(base);
          } else if (inEnglish) {
            // Absent from the active bundle but present in English -> fallback.
            // (Also covers active === "en", where English *is* the active bundle.)
            expected = enValueOf(base);
          } else {
            // Absent from both -> the literal key identifier is returned.
            expected = key;
            expectedMissing.add(key);
          }

          expect(service.t(key)).toBe(expected);
        }

        // Every key absent from both bundles records exactly one localized
        // missing-key warning that identifies it; no other key does.
        const missingWarnings = service
          .warnings()
          .filter((w) => w.key === WARNING_MISSING_KEY);
        const warnedKeys = new Set(missingWarnings.map((w) => w.params?.key));
        expect(warnedKeys).toEqual(expectedMissing);
        expect(missingWarnings).toHaveLength(expectedMissing.size);
      }),
      { numRuns: 200 },
    );
  });
});
