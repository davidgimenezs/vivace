// Localization Service.
//
// Resolves user-facing text keys to the active locale with English as the
// default and fallback. Hosts the en/es locale bundles, performs the
// active → English → key-identifier resolution chain, interpolates `{name}`
// placeholders, and records localized warnings (for an unsupported requested
// locale or a key absent from every bundle) so the GUI/tests can observe them.
//
// See design.md "Localization Service" and Requirement 3.

import { type LocalizedError, localizedError } from "@core/index";
import enBundle from "./en.json";
import esBundle from "./es.json";

/** A supported locale identifier. (Requirement 3.1) */
export type Locale = "en" | "es";

/** The locales Vivace supports: English and Spanish. (Requirement 3.1) */
export const SUPPORTED_LOCALES: readonly Locale[] = ["en", "es"];

/** The default and fallback locale for every deployment. (Requirement 3.2) */
export const FALLBACK_LOCALE: Locale = "en";

/** A locale bundle: text key → localized string. */
export type LocaleBundle = Record<string, string>;

/** Text key for the warning recorded when an unsupported locale is requested. */
export const WARNING_UNSUPPORTED_LOCALE = "warning.unsupportedLocale";

/** Text key for the warning recorded when a text key is absent everywhere. */
export const WARNING_MISSING_KEY = "warning.missingKey";

/** Narrow an arbitrary string to a {@link Locale} from the supported set. */
export function isSupportedLocale(value: string): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Replace `{name}` placeholders in a message template with the matching values
 * from `params`. Placeholders without a corresponding param are left intact.
 */
function interpolate(
  template: string,
  params?: Record<string, string>,
): string {
  if (params === undefined) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? params[name] : match,
  );
}

/**
 * Look up a text key in a locale bundle using an OWN-property check.
 *
 * Bundles are plain objects, so a bare bracket access (`bundle[key]`) would
 * resolve keys that collide with inherited `Object.prototype` members (e.g.
 * "valueOf", "toString", "constructor", "hasOwnProperty") to those inherited
 * functions rather than treating the key as absent. Guarding with
 * `Object.prototype.hasOwnProperty.call` ensures only keys the bundle actually
 * owns resolve, so collisions correctly fall through the resolution chain.
 * Returns `undefined` when the bundle does not own the key. (Requirement 3.6)
 */
function lookup(bundle: LocaleBundle | undefined, key: string): string | undefined {
  if (bundle === undefined || !Object.prototype.hasOwnProperty.call(bundle, key)) {
    return undefined;
  }
  return bundle[key];
}

/** The built-in locale bundles, keyed by locale. `en` is authoritative. */
const BUILTIN_BUNDLES: Record<Locale, LocaleBundle> = {
  en: enBundle as LocaleBundle,
  es: esBundle as LocaleBundle,
};

/**
 * Resolves user-facing text to the active locale.
 *
 * The active locale defaults to English. {@link setLocale} switches it, falling
 * back to English (with a recorded warning) for any unsupported request.
 * {@link t} resolves a key through the active locale, then the English
 * fallback, then the literal key identifier (recording a warning in that last
 * case). Recorded warnings are themselves localized: they are stored as
 * {@link LocalizedError} records (text key + params) and exposed via
 * {@link warnings} so a caller can resolve them through {@link t}.
 */
export class LocalizationService {
  private active: Locale = FALLBACK_LOCALE;
  private readonly bundles: Record<Locale, LocaleBundle>;
  private readonly recordedWarnings: LocalizedError[] = [];

  /**
   * @param bundles Optional locale bundles to use instead of the built-in
   *   en/es JSON (primarily for testing fallback behavior with partial bundles).
   */
  constructor(bundles?: Record<Locale, LocaleBundle>) {
    this.bundles = bundles ?? BUILTIN_BUNDLES;
  }

  /** The currently active locale. */
  locale(): Locale {
    return this.active;
  }

  /**
   * Set the active locale.
   *
   * A requested locale within the supported set becomes active. Any locale
   * outside the supported set leaves English active and records a localized
   * warning identifying the requested unsupported locale. (Requirements 3.2, 3.7)
   */
  setLocale(requested: string): void {
    if (isSupportedLocale(requested)) {
      this.active = requested;
      return;
    }
    this.active = FALLBACK_LOCALE;
    this.recordWarning(WARNING_UNSUPPORTED_LOCALE, { locale: requested });
  }

  /**
   * Resolve a text key to a localized string.
   *
   * Resolution order: the active locale, then the English fallback, then — if
   * the key is absent from both — the literal key identifier (and a localized
   * warning identifying the missing key is recorded). `{name}` placeholders in
   * the resolved template are interpolated from `params`.
   * (Requirements 3.3, 3.5, 3.6)
   */
  t(key: string, params?: Record<string, string>): string {
    const fromActive = lookup(this.bundles[this.active], key);
    if (fromActive !== undefined) {
      return interpolate(fromActive, params);
    }

    const fromFallback = lookup(this.bundles[FALLBACK_LOCALE], key);
    if (fromFallback !== undefined) {
      return interpolate(fromFallback, params);
    }

    this.recordWarning(WARNING_MISSING_KEY, { key });
    return key;
  }

  /**
   * The localized warnings recorded so far, in the order they occurred.
   *
   * Each warning is a {@link LocalizedError} (text key + params) that a caller
   * resolves to display text via {@link t}. Returns a copy so callers cannot
   * mutate the service's internal log.
   */
  warnings(): readonly LocalizedError[] {
    return [...this.recordedWarnings];
  }

  /** Clear the recorded-warning log. */
  clearWarnings(): void {
    this.recordedWarnings.length = 0;
  }

  /** Append a localized warning (text key + params) to the recorded log. */
  private recordWarning(key: string, params?: Record<string, string>): void {
    this.recordedWarnings.push(localizedError(key, params));
  }
}
