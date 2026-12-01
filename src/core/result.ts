// The Result/error model for vivace-core.
//
// Failable operations return a `Result` rather than throwing, so callers handle
// success and failure explicitly and errors stay localizable. See design.md
// "Error Model".

/**
 * A localizable error.
 *
 * Carries a text `key` (resolved to the active locale by the Localization
 * Service) rather than a hard-coded message, plus optional `params` for
 * interpolation (e.g. the offending attribute name or a list of available ids).
 * (Requirement 3.5)
 */
export interface LocalizedError {
  /** Text key for the message, resolved via LocalizationService.t(key, params). */
  key: string;
  /** Optional interpolation values for the message template. */
  params?: Record<string, string>;
}

/**
 * The result of a failable operation: either a success carrying a value of type
 * `T`, or a failure carrying an error of type `E` (typically {@link LocalizedError}).
 */
export type Result<T, E> =
  | { ok: true; value: T }
  | { ok: false; error: E };

/** Construct a successful {@link Result}. */
export function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}

/** Construct a failed {@link Result}. */
export function err<E>(error: E): { ok: false; error: E } {
  return { ok: false, error };
}

/** Type guard narrowing a {@link Result} to its success branch. */
export function isOk<T, E>(
  result: Result<T, E>,
): result is { ok: true; value: T } {
  return result.ok;
}

/** Type guard narrowing a {@link Result} to its failure branch. */
export function isErr<T, E>(
  result: Result<T, E>,
): result is { ok: false; error: E } {
  return !result.ok;
}

/** Construct a {@link LocalizedError} from a text key and optional params. */
export function localizedError(
  key: string,
  params?: Record<string, string>,
): LocalizedError {
  return params === undefined ? { key } : { key, params };
}
