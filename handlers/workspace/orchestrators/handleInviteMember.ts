import { MemberService, type WorkspaceMember } from 'member-service';
import { success, requestError } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const memberService = new MemberService();

/**
 * POST /workspaces/{workspaceId}/members
 *
 * 1. Resolve the invitee by email (404 when there's no such user).
 * 2. Add the membership (409 when they're already a member).
 * 3. Build the response from the user found in step 1 plus the fields the
 *    write set -- no listMembers() re-query, since a fresh member wouldn't
 *    reliably show up yet on that eventually-consistent Query.
 */
export const handleInviteMember = traceAsync(logger, 'orchestrator', 'handleInviteMember', async (correlationId: string, workspaceId: string, body: string | undefined): Promise<Response> => {
  const email = memberService.toInviteEmail(parseJsonBody(body));

  const user = await memberService.findUserByEmail(email);
  if (!user) return requestError(404, 'NOT_FOUND', 'No Filacrypt user with that email', correlationId);

  const membership = await memberService.addMember(workspaceId, user.id);

  const member: WorkspaceMember = { userId: user.id, name: user.name, email: user.email, ...membership };
  return success(201, { member }, correlationId);
});
