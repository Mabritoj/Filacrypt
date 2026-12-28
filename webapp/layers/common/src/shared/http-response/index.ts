import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { clientMessageFor, detailsFor, errorCodeFor, statusCodeFor } from 'domain-errors';

/**
 * The HTTP API's response shapes, shared by every handler behind it. Only the
 * web layer and orchestrators build responses; services raise domain errors.
 */
export type Response = APIGatewayProxyStructuredResultV2;

/** The header every response carries, success or error. */
export function correlationHeaders(correlationId: string): Record<string, string> {
  return { 'X-Correlation-Id': correlationId };
}

/** Said outright: API Gateway doesn't label a body as JSON by itself. */
function jsonHeaders(correlationId: string): Record<string, string> {
  return { 'Content-Type': 'application/json', ...correlationHeaders(correlationId) };
}

export function success(statusCode: number, data: unknown, correlationId: string): Response {
  return { statusCode, headers: jsonHeaders(correlationId), body: JSON.stringify(data) };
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
    headers: jsonHeaders(correlationId),
    body: JSON.stringify({ error: { code, message, ...details } }),
  };
}

/**
 * The response for anything a route threw: a domain error keeps its status,
 * code, message and details; any other error is a 500 with `fallbackMessage`,
 * so its real cause never reaches the client.
 */
export function errorResponse(err: unknown, fallbackMessage: string, correlationId: string): Response & { statusCode: number } {
  const statusCode = statusCodeFor(err, 500);
  return {
    ...requestError(statusCode, errorCodeFor(err), clientMessageFor(err, fallbackMessage), correlationId, detailsFor(err)),
    statusCode,
  };
}

/** What "Request completed" records about a response; a 5xx is an error outcome. */
export function statusSummary(response: { statusCode?: number }): { status?: number; outcome?: 'error' } {
  return {
    status: response.statusCode,
    ...((response.statusCode ?? 200) >= 500 ? { outcome: 'error' as const } : {}),
  };
}
