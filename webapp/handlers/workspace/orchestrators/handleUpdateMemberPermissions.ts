import { MemberService, type FilamentPermissions } from 'member-service';
import { success, requestError } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const memberService = new MemberService();

/** PATCH /workspaces/{workspaceId}/members/{userId}/permissions */
export const handleUpdateMemberPermissions = traceAsync(logger, 'orchestrator', 'handleUpdateMemberPermissions', async (
  correlationId: string,
  workspaceId: string,
  userId: string,
  updates: Partial<FilamentPermissions>,
): Promise<Response> => {
  const member = await memberService.updateMemberPermissions(workspaceId, userId, updates);
  if (!member) return requestError(404, 'NOT_FOUND', 'Member not found', correlationId);
  return success(200, { member }, correlationId);
});
