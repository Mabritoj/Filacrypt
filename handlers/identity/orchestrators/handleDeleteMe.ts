import { AccountService } from 'account-service';
import { UserService } from 'user-service';
import { noContent, requestError } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import { logger } from '../util/logger.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';

const accountService = new AccountService();
const userService = new UserService();

/**
 * DELETE /me -- body `{ workspaceResolutions: { [workspaceId]: { action, newOwnerId? } } }`.
 *
 * 1. Work out which owned workspaces need a decision, and check the body
 *    supplies one for each (400 otherwise).
 * 2. Delete the account's data (404 if there is no account).
 * 3. Delete the Cognito user LAST. If that fails, the data is already gone:
 *    log it for manual cleanup and still succeed. The reverse order would
 *    risk a user locked out of an account whose data can never be removed.
 */
export const handleDeleteMe = traceAsync(logger, 'orchestrator', 'handleDeleteMe', async (correlationId: string, userId: string, body: string | undefined): Promise<Response> => {
  const request = parseJsonBody(body);

  const impact = await accountService.getDeletionImpact(userId);
  const resolutions = accountService.toResolutions(impact, request);

  const deleted = await accountService.deleteAccountData(userId, resolutions);
  if (!deleted) return requestError(404, 'NOT_FOUND', 'User not found', correlationId);

  try {
    await userService.deleteSignIn(userId);
  } catch (err) {
    logger.error('Account data deleted but Cognito user deletion failed -- manual cleanup needed', {
      userId,
      error: (err as Error).message,
    });
  }

  return noContent(correlationId);
});
