import { MemberService } from 'member-service';
import { noContent, requestError } from '../response.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const memberService = new MemberService();

/** DELETE /workspaces/{workspaceId}/members/{userId} */
export const handleRemoveMember = traceAsync(logger, 'orchestrator', 'handleRemoveMember', async (correlationId: string, workspaceId: string, userId: string): Promise<Response> => {
  const removed = await memberService.removeMember(workspaceId, userId);
  if (!removed) return requestError(404, 'NOT_FOUND', 'Member not found', correlationId);
  return noContent(correlationId);
});
