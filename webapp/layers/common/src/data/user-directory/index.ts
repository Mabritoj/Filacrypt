import { CognitoIdentityProviderClient, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { requireEnv } from 'env-config';
import { createLogger, traceAsync } from 'logger';

const logger = createLogger('user-directory');

/**
 * The only Cognito client. Everything is created on first use, not at module
 * load: a function that imports this but never deletes a user (e.g. GET /me)
 * must not need USER_POOL_ID at cold start.
 */
let client: CognitoIdentityProviderClient | undefined;
let userPoolId: string | undefined;

function getClient(): CognitoIdentityProviderClient {
  client ??= new CognitoIdentityProviderClient({});
  return client;
}

function getUserPoolId(): string {
  userPoolId ??= requireEnv('USER_POOL_ID');
  return userPoolId;
}

/** Deletes the Cognito user whose username is `userId` (the JWT `sub`). Traced as "cognito.adminDeleteUser". */
export const deleteUser = traceAsync(logger, 'data', 'cognito.adminDeleteUser', async (userId: string): Promise<void> => {
  await getClient().send(new AdminDeleteUserCommand({ UserPoolId: getUserPoolId(), Username: userId }));
});
