import { MemberService, canRemoveMember, hasFilamentPermission, isOwnerOrAdmin } from 'member-service';
import { ROUTE_REQUIREMENTS } from '../util/routeRequirements.js';
import { allow, deny } from '../util/decision.js';
import type { AuthorizerResult } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const memberService = new MemberService();

/**
 * Lambda REQUEST authorizer, in front of every /workspaces/{workspaceId}/...
 * route.
 *
 * Decides whether an already-verified caller may use `routeKey` in this
 * workspace: the route's requirement (an unknown route is denied), then the
 * caller's membership, then the rule. Removing a member also reads the target,
 * because nobody can remove the owner, and only the owner can remove an admin. Every outcome is logged once, with
 * its reason (util/decision.ts).
 */
export const handleAuthorize = traceAsync(logger, 'orchestrator', 'handleAuthorize', async (
  correlationId: string,
  userId: string,
  workspaceId: string,
  routeKey: string,
  targetUserId: string | undefined,
): Promise<AuthorizerResult> => {
  const request = { routeKey, workspaceId, userId };

  const requirement = ROUTE_REQUIREMENTS[routeKey];
  if (!requirement) return deny(request, 'UNKNOWN_ROUTE');

  const member = await memberService.getMember(userId, workspaceId);
  if (!member) return deny(request, 'NOT_A_MEMBER');

  switch (requirement.kind) {
    case 'connectionItself':
      return deny(request, 'CONNECTION_ONLY');

    case 'member':
      return allow(request, member.role);

    case 'ownerOrAdmin':
      return isOwnerOrAdmin(member)
        ? allow(request, member.role)
        : deny(request, 'ROLE_REQUIRED', { role: member.role, required: 'owner or admin' });

    case 'ownerOnly':
      return member.role === 'owner'
        ? allow(request, member.role)
        : deny(request, 'ROLE_REQUIRED', { role: member.role, required: 'owner' });

    case 'filament':
      return hasFilamentPermission(member, requirement.action)
        ? allow(request, member.role)
        : deny(request, 'FILAMENT_PERMISSION_MISSING', { role: member.role, action: requirement.action });

    case 'removeMember': {
      if (!isOwnerOrAdmin(member)) {
        return deny(request, 'ROLE_REQUIRED', { role: member.role, required: 'owner or admin' });
      }
      if (!targetUserId) return deny(request, 'MISSING_TARGET_USER');
      const target = await memberService.getMember(targetUserId, workspaceId);
      // Not a member: the handler answers that with a 404.
      if (!target || canRemoveMember(member, target)) return allow(request, member.role);
      return target.role === 'owner'
        ? deny(request, 'CANNOT_REMOVE_OWNER', { targetUserId })
        : deny(request, 'ROLE_REQUIRED', { role: member.role, required: 'owner', targetUserId });
    }
  }
});
