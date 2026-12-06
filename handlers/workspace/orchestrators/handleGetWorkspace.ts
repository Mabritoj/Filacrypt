import { WorkspaceService } from 'workspace-service';
import { MemberService } from 'member-service';
import { success, requestError } from '../response.js';
import type { Caller, Response } from '../types.js';

const workspaceService = new WorkspaceService();
const memberService = new MemberService();

/**
 * GET /workspaces/{workspaceId}
 *
 * The workspace plus the caller's own role (from the authorizer) and filament
 * permissions (from their membership). The two reads are independent, so they
 * run together.
 */
export async function handleGetWorkspace(correlationId: string, caller: Caller, workspaceId: string): Promise<Response> {
  const [workspace, member] = await Promise.all([
    workspaceService.getWorkspace(workspaceId),
    memberService.getMember(caller.userId, workspaceId),
  ]);
  if (!workspace) return requestError(404, 'NOT_FOUND', 'Workspace not found', correlationId);

  return success(
    200,
    { workspace: { ...workspace, callerRole: caller.role, callerFilamentPermissions: member?.filamentPermissions } },
    correlationId,
  );
}
