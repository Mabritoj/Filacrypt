import { httpError } from 'domain-errors';

/** A request body as an object; an absent body is `{}`, malformed JSON is a 400. */
export function parseJsonBody(body: string | undefined): Record<string, unknown> {
  if (!body) return {};
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    throw httpError(400, 'VALIDATION_ERROR', 'Request body must be valid JSON');
  }
}
