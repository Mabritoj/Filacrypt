import { MemberService } from 'member-service';
import { success } from '../response.js';
import type { Response } from '../types.js';

const memberService = new MemberService();

/** GET /workspaces/{workspaceId}/members */
export async function handleListMembers(correlationId: string, workspaceId: string): Promise<Response> {
  const members = await memberService.listMembers(workspaceId);
  return success(200, { members }, correlationId);
}
