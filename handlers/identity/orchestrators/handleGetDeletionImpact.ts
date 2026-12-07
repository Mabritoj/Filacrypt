import { AccountService } from 'account-service';
import { success } from '../response.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const accountService = new AccountService();

/**
 * GET /me/deletion-impact -- the workspaces that need a reassign-or-delete
 * decision before the caller can delete their account.
 */
export const handleGetDeletionImpact = traceAsync(logger, 'orchestrator', 'handleGetDeletionImpact', async (correlationId: string, userId: string): Promise<Response> => {
  const workspaces = await accountService.getDeletionImpact(userId);
  return success(200, { workspaces }, correlationId);
});
