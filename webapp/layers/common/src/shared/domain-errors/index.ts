/**
 * The error contract between domain services and the web layer. A service
 * throws `httpError(...)` for a failure the client should see; the handler's
 * single catch block maps it to a response with these helpers. Any other
 * error is unexpected and becomes a generic 500, so infrastructure details
 * (table names, SDK messages) never reach the client.
 */
export interface DomainError extends Error {
  readonly isDomainError: true;
  readonly statusCode: number;
  readonly code: string;
  /** Extra client-facing fields, merged into the response's error object. */
  readonly details?: Record<string, unknown>;
}

export function httpError(
  statusCode: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): DomainError {
  return Object.assign(new Error(message), {
    name: 'DomainError',
    isDomainError: true as const,
    statusCode,
    code,
    details,
  });
}

/**
 * Duck-typed rather than `instanceof`: the handler bundle and the layer
 * packages are separate modules at runtime, so a class identity check is
 * one packaging change away from silently failing.
 */
export function isDomainError(err: unknown): err is DomainError {
  return typeof err === 'object' && err !== null && (err as { isDomainError?: unknown }).isDomainError === true;
}

export function statusCodeFor(err: unknown, fallback = 500): number {
  return isDomainError(err) ? err.statusCode : fallback;
}

export function errorCodeFor(err: unknown, fallback = 'INTERNAL_ERROR'): string {
  return isDomainError(err) ? err.code : fallback;
}

/** A domain error's extra client-facing fields; undefined for anything else. */
export function detailsFor(err: unknown): Record<string, unknown> | undefined {
  return isDomainError(err) ? err.details : undefined;
}

export function clientMessageFor(err: unknown, fallback = 'Internal server error'): string {
  return isDomainError(err) ? err.message : fallback;
}
