import type { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { requireEnv } from 'env-config';
import { createLogger, traceAsync } from 'logger';

const logger = createLogger('user-directory');

/**
 * The only Cognito client. The SDK is loaded and the client created on first
 * use, not at module load: GET /me, which opens every page, shares a function
 * with deleting an account, and starts sooner without them.
 */
let client: CognitoIdentityProviderClient | undefined;
let userPoolId: string | undefined;

function getUserPoolId(): string {
  userPoolId ??= requireEnv('USER_POOL_ID');
  return userPoolId;
}

/** Deletes the Cognito user whose username is `userId` (the JWT `sub`). Traced as "cognito.adminDeleteUser". */
export const deleteUser = traceAsync(logger, 'data', 'cognito.adminDeleteUser', async (userId: string): Promise<void> => {
  const { AdminDeleteUserCommand, CognitoIdentityProviderClient } = await import('@aws-sdk/client-cognito-identity-provider');
  client ??= new CognitoIdentityProviderClient({});
  await client.send(new AdminDeleteUserCommand({ UserPoolId: getUserPoolId(), Username: userId }));
});
