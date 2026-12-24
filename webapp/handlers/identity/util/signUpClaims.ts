import { getUserId } from 'event-utils';
import type { IdentityEvent, SignUpClaims } from '../types.js';

/** The signing-up user's id, email and verification status from their ID token. */
export function signUpClaims(event: IdentityEvent): SignUpClaims {
  const claims = event.requestContext.authorizer.jwt.claims;
  return {
    userId: getUserId(event),
    email: claims.email as string,
    emailVerified: claims.email_verified === 'true',
  };
}
