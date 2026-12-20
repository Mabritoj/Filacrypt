import { WorkspaceService } from 'workspace-service';
import { MemberService } from 'member-service';
import { success, requestError } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import type { Caller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const workspaceService = new WorkspaceService();
const memberService = new MemberService();

/**
 * PATCH /workspaces/{workspaceId}
 *
 * Validates the body before touching DynamoDB, then runs the write and the
 * caller's membership read together (they're independent) so the response has
 * the same shape as GET.
 */
export const handleUpdateWorkspace = traceAsync(logger, 'orchestrator', 'handleUpdateWorkspace', async (
  correlationId: string,
  caller: Caller,
  workspaceId: string,
  body: string | undefined,
): Promise<Response> => {
  const updates = workspaceService.toUpdateInput(parseJsonBody(body));

  const [workspace, member] = await Promise.all([
    workspaceService.updateWorkspace(workspaceId, updates),
    memberService.getMember(caller.userId, workspaceId),
  ]);
  if (!workspace) return requestError(404, 'NOT_FOUND', 'Workspace not found', correlationId);

  return success(
    200,
    { workspace: { ...workspace, callerRole: caller.role, callerFilamentPermissions: member?.filamentPermissions } },
    correlationId,
  );
});
