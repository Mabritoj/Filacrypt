import { WorkspaceService, type UpdateWorkspaceInput } from 'workspace-service';
import { MemberService } from 'member-service';
import { success, requestError } from 'http-response';
import type { Caller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { callerWorkspace } from '../util/callerWorkspace.js';
import { logger } from '../util/logger.js';

const workspaceService = new WorkspaceService();
const memberService = new MemberService();

/**
 * PATCH /workspaces/{workspaceId}
 *
 * Runs the write and the caller's membership read together (they're independent) so the response has
 * the same shape as GET.
 */
export const handleUpdateWorkspace = traceAsync(logger, 'orchestrator', 'handleUpdateWorkspace', async (
  correlationId: string,
  caller: Caller,
  workspaceId: string,
  updates: UpdateWorkspaceInput,
): Promise<Response> => {
  const [workspace, member] = await Promise.all([
    workspaceService.updateWorkspace(workspaceId, updates),
    memberService.getMember(caller.userId, workspaceId),
  ]);
  if (!workspace) return requestError(404, 'NOT_FOUND', 'Workspace not found', correlationId);

  return success(200, { workspace: callerWorkspace(workspace, caller, member) }, correlationId);
});
