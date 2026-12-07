import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { requireEnv } from 'env-config';

/**
 * Cognito ID-token verification for the functions that check tokens
 * themselves (the permission authorizer and the chat Function URL). Workspace
 * membership and permission rules live in member-service.
 */

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

/**
 * tokenUse: 'id' matters. The frontend signs requests with the Cognito ID
 * token, and accepting an access token here would let a token minted for a
 * different purpose stand in for proof of identity.
 *
 * Lazily constructed (memoized on first call), not at module load: an eager
 * requireEnv() at module scope would make every function that imports this
 * module -- including ones with no Cognito env vars set, like
 * WorkspaceFunction -- fail at cold start unless it also had
 * COGNITO_USER_POOL_ID/COGNITO_CLIENT_ID configured. Only the two callers
 * that actually invoke verifyBearerToken (PermissionAuthorizerFunction,
 * ChatFunction) need those set, and only paid for it when it's actually
 * called.
 */
let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;

function getVerifier() {
  if (!verifier) {
    verifier = CognitoJwtVerifier.create({
      userPoolId: requireEnv('COGNITO_USER_POOL_ID'),
      tokenUse: 'id',
      clientId: requireEnv('COGNITO_CLIENT_ID'),
    });
  }
  return verifier;
}

export async function verifyBearerToken(authHeader: string | undefined): Promise<string> {
  if (!authHeader?.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing bearer token');
  }

  const token = authHeader.slice('Bearer '.length);

  let payload: { sub?: string };
  try {
    payload = await getVerifier().verify(token);
  } catch {
    throw new UnauthorizedError('Invalid token');
  }

  if (!payload.sub) {
    throw new UnauthorizedError('Token has no subject');
  }

  return payload.sub;
}
