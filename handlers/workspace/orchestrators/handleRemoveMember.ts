import { MemberService } from 'member-service';
import { noContent, requestError } from '../response.js';
import type { Response } from '../types.js';

const memberService = new MemberService();

/** DELETE /workspaces/{workspaceId}/members/{userId} */
export async function handleRemoveMember(correlationId: string, workspaceId: string, userId: string): Promise<Response> {
  const removed = await memberService.removeMember(workspaceId, userId, correlationId);
  if (!removed) return requestError(404, 'NOT_FOUND', 'Member not found', correlationId);
  return noContent(correlationId);
}
