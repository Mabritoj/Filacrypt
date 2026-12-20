import { AccountService } from 'account-service';
import { success, requestError } from '../response.js';
import { logger } from '../util/logger.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';

const accountService = new AccountService();

/** GET /me -- the caller's profile and the ids of every workspace they belong to. */
export const handleGetMe = traceAsync(logger, 'orchestrator', 'handleGetMe', async (correlationId: string, userId: string): Promise<Response> => {
  const result = await accountService.getUserAndWorkspaces(userId);
  if (!result) {
    logger.warning('User not provisioned yet', { userId });
    return requestError(404, 'NOT_FOUND', 'User not found', correlationId);
  }
  return success(200, result, correlationId);
});
