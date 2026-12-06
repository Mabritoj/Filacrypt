import { httpError } from 'domain-errors';
import { getUserId } from 'event-utils';
import type { IdentityEvent, SignUpClaims } from '../types.js';

/** A request body as an object; an absent body is `{}`, malformed JSON is a 400. */
export function parseJsonBody(body: string | undefined): Record<string, unknown> {
  if (!body) return {};
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    throw httpError(400, 'VALIDATION_ERROR', 'Request body must be valid JSON');
  }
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
