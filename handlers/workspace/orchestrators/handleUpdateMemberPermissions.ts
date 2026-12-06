import { MemberService } from 'member-service';
import { success, requestError } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import type { Response } from '../types.js';

const memberService = new MemberService();

/** PATCH /workspaces/{workspaceId}/members/{userId}/permissions */
export async function handleUpdateMemberPermissions(
  correlationId: string,
  workspaceId: string,
  userId: string,
  body: string | undefined,
): Promise<Response> {
  const updates = memberService.toPermissionUpdates(parseJsonBody(body));
  const member = await memberService.updateMemberPermissions(workspaceId, userId, updates, correlationId);
  if (!member) return requestError(404, 'NOT_FOUND', 'Member not found', correlationId);
  return success(200, { member }, correlationId);
}
