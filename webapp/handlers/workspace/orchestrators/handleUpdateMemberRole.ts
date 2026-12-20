import { MemberService } from 'member-service';
import { success, requestError } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const memberService = new MemberService();

/**
 * PATCH /workspaces/{workspaceId}/members/{userId}/role
 *
 * The service refuses to change the owner's role (400), so an owner can't
 * orphan the workspace by demoting themselves.
 */
export const handleUpdateMemberRole = traceAsync(logger, 'orchestrator', 'handleUpdateMemberRole', async (
  correlationId: string,
  workspaceId: string,
  userId: string,
  body: string | undefined,
): Promise<Response> => {
  const role = memberService.toAssignableRole(parseJsonBody(body));
  const member = await memberService.updateMemberRole(workspaceId, userId, role);
  if (!member) return requestError(404, 'NOT_FOUND', 'Member not found', correlationId);
  return success(200, { member }, correlationId);
});
