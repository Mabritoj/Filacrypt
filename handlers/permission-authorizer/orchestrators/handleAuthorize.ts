import { MemberService, hasFilamentPermission, isOwnerOrAdmin, isRemovable, type Member } from 'member-service';
import { ROUTE_REQUIREMENTS } from '../util/routeRequirements.js';
import { DENY, type AuthorizerResult } from '../types.js';

const memberService = new MemberService();

const allow = (userId: string, member: Member): AuthorizerResult => ({
  isAuthorized: true,
  context: { userId, role: member.role },
});

/**
 * Lambda REQUEST authorizer, in front of every /workspaces/{workspaceId}/...
 * route.
 *
 * Decides whether an already-verified caller may use `routeKey` in this
 * workspace: the route's requirement (an unknown route is denied), then the
 * caller's membership, then the rule. Removing a member also reads the target,
 * because the owner can never be removed.
 */
export async function handleAuthorize(
  correlationId: string,
  userId: string,
  workspaceId: string,
  routeKey: string,
  targetUserId: string | undefined,
): Promise<AuthorizerResult> {
  const requirement = ROUTE_REQUIREMENTS[routeKey];
  if (!requirement) return DENY;

  const member = await memberService.getMember(userId, workspaceId);
  if (!member) return DENY;

  switch (requirement.kind) {
    case 'member':
      return allow(userId, member);

    case 'ownerOrAdmin':
      return isOwnerOrAdmin(member) ? allow(userId, member) : DENY;

    case 'ownerOnly':
      return member.role === 'owner' ? allow(userId, member) : DENY;

    case 'filament':
      return hasFilamentPermission(member, requirement.action) ? allow(userId, member) : DENY;

    case 'removeMember': {
      if (!isOwnerOrAdmin(member)) return DENY;
      if (!targetUserId) return DENY;
      const target = await memberService.getMember(targetUserId, workspaceId);
      return isRemovable(target) ? allow(userId, member) : DENY;
    }
  }
}
