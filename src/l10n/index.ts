// Localization Service: resolves user-facing text keys to the active locale
// with English as the default and fallback. Hosts the en/es locale bundles.
//
// Public surface of the `@l10n` module. See design.md "Localization Service"
// and Requirement 3.
export {
  LocalizationService,
  SUPPORTED_LOCALES,
  FALLBACK_LOCALE,
  WARNING_UNSUPPORTED_LOCALE,
  WARNING_MISSING_KEY,
  isSupportedLocale,
} from "./localization";
export type { Locale, LocaleBundle } from "./localization";
