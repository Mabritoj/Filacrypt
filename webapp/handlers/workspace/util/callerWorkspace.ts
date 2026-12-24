import type { Member } from 'member-service';
import type { Workspace } from 'workspace-service';
import type { Caller } from '../types.js';

/** A workspace as its GET and PATCH both answer it: with what the caller may do there. */
export function callerWorkspace(workspace: Workspace, caller: Caller, member: Member | null) {
  return { ...workspace, callerRole: caller.role, callerFilamentPermissions: member?.filamentPermissions };
}
