import { AccountService } from 'account-service';
import { success } from '../response.js';
import type { Response } from '../types.js';

const accountService = new AccountService();

/**
 * GET /me/deletion-impact -- the workspaces that need a reassign-or-delete
 * decision before the caller can delete their account.
 */
export async function handleGetDeletionImpact(correlationId: string, userId: string): Promise<Response> {
  const workspaces = await accountService.getDeletionImpact(userId);
  return success(200, { workspaces }, correlationId);
}
