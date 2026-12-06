import type { Response } from './types.js';

/** The header every identity response carries, success or error. */
export function correlationHeaders(correlationId: string): Record<string, string> {
  return { 'X-Correlation-Id': correlationId };
}

export function success(statusCode: number, data: unknown, correlationId: string): Response {
  return { statusCode, headers: correlationHeaders(correlationId), body: JSON.stringify(data) };
}

export function noContent(correlationId: string): Response {
  return { statusCode: 204, headers: correlationHeaders(correlationId) };
}

/**
 * The API's error envelope: `{ error: { code, message, ...details } }`.
 * `details` carries extra client-facing fields, e.g. RESOLUTION_REQUIRED's
 * `workspaceIds`.
 */
export function requestError(
  statusCode: number,
  code: string,
  message: string,
  correlationId: string,
  details?: Record<string, unknown>,
): Response {
  return {
    statusCode,
    headers: correlationHeaders(correlationId),
    body: JSON.stringify({ error: { code, message, ...details } }),
  };
}
