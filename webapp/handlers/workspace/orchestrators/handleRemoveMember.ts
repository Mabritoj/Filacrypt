import { MemberService } from 'member-service';
import { NotificationService } from 'notification-service';
import { noContent, requestError } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const memberService = new MemberService();
const notificationService = new NotificationService();

/**
 * DELETE /workspaces/{workspaceId}/members/{userId}
 *
 * Their notifications about this workspace go first: if that fails, the member
 * is still there and it can be tried again.
 */
export const handleRemoveMember = traceAsync(logger, 'orchestrator', 'handleRemoveMember', async (correlationId: string, workspaceId: string, userId: string): Promise<Response> => {
  await notificationService.deleteFromWorkspace(userId, workspaceId);
  const removed = await memberService.removeMember(workspaceId, userId);
  if (!removed) return requestError(404, 'NOT_FOUND', 'Member not found', correlationId);
  return noContent(correlationId);
});
