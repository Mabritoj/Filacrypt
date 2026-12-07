import { httpError } from 'domain-errors';
import { getUserId } from 'event-utils';
import type { IdentityEvent, SignUpClaims } from '../types.js';

/**
 * A request body as an object; an absent body is `{}`. Malformed JSON, and
 * JSON that isn't an object (`null`, a string, a number, an array), are a 400
 * -- every route reads fields off the body, so anything else would crash.
 */
export function parseJsonBody(body: string | undefined): Record<string, unknown> {
  if (!body) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw httpError(400, 'VALIDATION_ERROR', 'Request body must be valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw httpError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

/** The signing-up user's id, email and verification status from their ID token. */
export function signUpClaims(event: IdentityEvent): SignUpClaims {
  const claims = event.requestContext.authorizer.jwt.claims;
  return {
    userId: getUserId(event),
    email: claims.email as string,
    emailVerified: claims.email_verified === 'true',
  };
}
