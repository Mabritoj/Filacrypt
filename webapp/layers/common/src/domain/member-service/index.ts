import { getMainTable, isConditionalCheckFailed, type Table } from 'data-layer';
import { httpError } from 'domain-errors';
import { createLogger, traceMethods } from 'logger';
const logger = createLogger('member-service');

export type Role = 'owner' | 'admin' | 'member';

export interface FilamentPermissions {
  create: boolean;
  read: boolean;
  update: boolean;
  delete: boolean;
}

/** A caller's own membership: what authorization decisions need. */
export interface Member {
  role: Role;
  filamentPermissions?: FilamentPermissions;
}

/** A membership joined with the user's profile, as the members API returns it. */
export interface WorkspaceMember {
  userId: string;
  name: string;
  email: string;
  role: Role;
  filamentPermissions?: FilamentPermissions;
  joinedAt: string;
}

/** A membership's own fields, without the profile join. */
export interface MemberRecord extends Member {
  userId: string;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
}

export type AssignableRole = 'admin' | 'member';

const VALID_ROLES: AssignableRole[] = ['admin', 'member'];
const PERMISSION_KEYS: (keyof FilamentPermissions)[] = ['create', 'read', 'update', 'delete'];

const DEFAULT_FILAMENT_PERMISSIONS: FilamentPermissions = {
  create: false,
  read: false,
  update: false,
  delete: false,
};

/**
 * Access rules, as pure functions of a membership so the authorizer (per
 * route) and chat (per request) apply the same rule. Owner and admin have
 * implicit full filament access, per the design spec's Roles section; only a
 * `member` is checked against the granted flag.
 */
export function isOwnerOrAdmin(member: Member): boolean {
  return member.role === 'owner' || member.role === 'admin';
}

export function hasFilamentPermission(member: Member, action: keyof FilamentPermissions): boolean {
  return isOwnerOrAdmin(member) || member.filamentPermissions?.[action] === true;
}

/**
 * Who can remove whom from a workspace: the owner anyone but themselves, an
 * admin only plain members. Like making someone an admin, removing one is the
 * owner's decision.
 */
export function canRemoveMember(caller: Member, target: Member): boolean {
  if (target.role === 'owner') return false;
  return caller.role === 'owner' || (caller.role === 'admin' && target.role === 'member');
}

const memberKey = (workspaceId: string, userId: string) => ({ PK: `WORKSPACE#${workspaceId}`, SK: `MEMBER#${userId}` });
const profileKey = (userId: string) => ({ PK: `USER#${userId}`, SK: 'PROFILE' });

/** A MEMBER# item joined with its user's profile (which may be missing). */
function toWorkspaceMember(
  userId: string,
  item: Record<string, unknown>,
  profile: Record<string, unknown> | undefined,
): WorkspaceMember {
  return {
    userId,
    name: (profile?.name as string) ?? 'Unknown user',
    email: (profile?.email as string) ?? '',
    role: item.role as Role,
    filamentPermissions: item.filamentPermissions as FilamentPermissions | undefined,
    joinedAt: item.joinedAt as string,
  };
}

const validationError = (message: string) => httpError(400, 'VALIDATION_ERROR', message);

export class MemberService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  /** Read as last saved: access depends on it, so a removal or a change counts from the next request. */
  async getMember(userId: string, workspaceId: string): Promise<Member | null> {
    const item = await this.table.get({ Key: memberKey(workspaceId, userId), ConsistentRead: true });
    if (!item) return null;
    return { role: item.role as Role, filamentPermissions: item.filamentPermissions as FilamentPermissions | undefined };
  }

  /**
   * Throws a 403 unless the user may perform `action` on this workspace's
   * filament (see hasFilamentPermission).
   */
  async assertFilamentPermission(
    userId: string,
    workspaceId: string,
    action: keyof FilamentPermissions,
  ): Promise<Member> {
    const member = await this.getMember(userId, workspaceId);
    if (!member) throw httpError(403, 'FORBIDDEN', 'Not a member of this workspace');
    if (!hasFilamentPermission(member, action)) {
      throw httpError(403, 'FORBIDDEN', `Missing filament:${action} permission in this workspace`);
    }
    return member;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': `WORKSPACE#${workspaceId}`, ':skPrefix': 'MEMBER#' },
    });

    if (items.length === 0) return [];

    // One BatchGetItem per 100 members instead of a GetItem per member.
    const userIds = items.map((item) => (item.SK as string).replace('MEMBER#', ''));
    const profiles = await this.table.batchGet(
      userIds.map((userId) => profileKey(userId)),
      { ProjectionExpression: 'PK, #name, email', ExpressionAttributeNames: { '#name': 'name' } },
    );
    const profileByPk = new Map(profiles.map((profile) => [profile.PK as string, profile]));

    return items.map((item, i) => toWorkspaceMember(userIds[i], item, profileByPk.get(profileKey(userIds[i]).PK)));
  }

  /** The ids of every workspace the user belongs to (GSI1: USER#id -> WORKSPACE#id). */
  async listWorkspaceIdsForUser(userId: string): Promise<string[]> {
    const items = await this.table.query({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :userId',
      ExpressionAttributeValues: { ':userId': `USER#${userId}` },
    });
    return items.map((item) => (item.GSI1SK as string).replace('WORKSPACE#', ''));
  }

  /** A workspace's memberships with what each may do -- no profile reads. */
  async listMemberRecords(workspaceId: string): Promise<MemberRecord[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': `WORKSPACE#${workspaceId}`, ':skPrefix': 'MEMBER#' },
    });
    return items.map((item) => ({
      userId: (item.SK as string).replace('MEMBER#', ''),
      role: item.role as Role,
      filamentPermissions: item.filamentPermissions as FilamentPermissions | undefined,
    }));
  }

  /** GSI2 is claimed by this feature for email lookup: GSI2PK: EMAIL#{lowercased email}, GSI2SK: PROFILE. */
  async findUserByEmail(email: string): Promise<UserSummary | null> {
    const items = await this.table.query({
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :email',
      ExpressionAttributeValues: { ':email': `EMAIL#${email.toLowerCase()}` },
    });

    if (items.length === 0) return null;
    return {
      id: items[0].id as string,
      name: items[0].name as string,
      email: (items[0].email as string) ?? '',
    };
  }

  /** The invitee's email from an invite request body, trimmed; 400 when missing. */
  toInviteEmail(body: Record<string, unknown>): string {
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    if (!email) throw validationError('email is required');
    return email;
  }

  /**
   * Returns just the fields this write itself set -- not the full
   * WorkspaceMember -- so the caller can build the response from this plus
   * the name/email it already has, without a listMembers() re-query (a fresh
   * member wouldn't reliably show up yet on that eventually-consistent Query).
   * 409 when the user is already a member.
   */
  async addMember(
    workspaceId: string,
    userId: string,
  ): Promise<{ role: 'member'; filamentPermissions: FilamentPermissions; joinedAt: string }> {
    const now = new Date().toISOString();
    try {
      await this.table.put({
        Item: {
          ...memberKey(workspaceId, userId),
          type: 'MEMBERSHIP',
          GSI1PK: `USER#${userId}`,
          GSI1SK: `WORKSPACE#${workspaceId}`,
          role: 'member',
          filamentPermissions: DEFAULT_FILAMENT_PERMISSIONS,
          joinedAt: now,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      });
    } catch (err) {
      if (isConditionalCheckFailed(err)) {
        throw httpError(409, 'ALREADY_MEMBER', 'User is already a member of this workspace');
      }
      throw err;
    }
    logger.info('Member added', { workspaceId, userId });
    return { role: 'member', filamentPermissions: DEFAULT_FILAMENT_PERMISSIONS, joinedAt: now };
  }

  /** The requested role from a role-change body; 400 unless it's 'admin' or 'member'. */
  toAssignableRole(body: Record<string, unknown>): AssignableRole {
    if (typeof body.role !== 'string' || !VALID_ROLES.includes(body.role as AssignableRole)) {
      throw validationError("role must be 'admin' or 'member'");
    }
    return body.role as AssignableRole;
  }

  /**
   * Null when the target isn't a member.
   *
   * The route's ownerOnly authorizer requirement only checks the CALLER --
   * nothing else stops an owner from demoting themselves via their own userId
   * in the path, which would orphan the workspace (no member left with role:
   * 'owner' means ownerOnly denies everyone, forever). Guard the TARGET here.
   */
  async updateMemberRole(
    workspaceId: string,
    userId: string,
    role: AssignableRole,
  ): Promise<WorkspaceMember | null> {
    const target = await this.getMember(userId, workspaceId);
    if (target?.role === 'owner') {
      throw validationError("Cannot change the workspace owner's role -- use account deletion's ownership transfer instead");
    }

    try {
      const attributes = await this.table.update({
        Key: memberKey(workspaceId, userId),
        UpdateExpression: 'SET #role = :role',
        ExpressionAttributeNames: { '#role': 'role' },
        ExpressionAttributeValues: { ':role': role },
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      });
      logger.info('Member role updated', { workspaceId, userId, role });
      return await this.hydrateMember(userId, attributes!);
    } catch (err) {
      if (isConditionalCheckFailed(err)) return null;
      throw err;
    }
  }

  /**
   * The permission changes from a permissions body. Unlike the other PATCH
   * bodies, an unrecognized key is a 400 rather than ignored.
   */
  toPermissionUpdates(body: Record<string, unknown>): Partial<FilamentPermissions> {
    const input = body.filamentPermissions;
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      throw validationError('filamentPermissions is required and must be an object');
    }

    const updates: Partial<FilamentPermissions> = {};
    for (const [key, value] of Object.entries(input)) {
      if (!PERMISSION_KEYS.includes(key as keyof FilamentPermissions)) {
        throw validationError(`Unrecognized permission key: ${key}`);
      }
      if (typeof value !== 'boolean') {
        throw validationError(`${key} must be a boolean`);
      }
      updates[key as keyof FilamentPermissions] = value;
    }
    return updates;
  }

  /**
   * Null when the target isn't a member. With nothing to change, returns the
   * current member. The owner has full access whatever is stored, and their
   * membership has no permissions to change, so for them it's a 400.
   */
  async updateMemberPermissions(
    workspaceId: string,
    userId: string,
    updates: Partial<FilamentPermissions>,
  ): Promise<WorkspaceMember | null> {
    const existing = await this.table.get({ Key: memberKey(workspaceId, userId) });
    if (!existing) return null;
    if (existing.role === 'owner') {
      throw validationError('The workspace owner always has full access');
    }

    const keys = Object.keys(updates) as (keyof FilamentPermissions)[];
    if (keys.length === 0) return this.hydrateMember(userId, existing);

    try {
      const attributes = await this.table.update({
        Key: memberKey(workspaceId, userId),
        UpdateExpression: `SET ${keys.map((_key, i) => `filamentPermissions.#k${i} = :v${i}`).join(', ')}`,
        ExpressionAttributeNames: Object.fromEntries(keys.map((key, i) => [`#k${i}`, key])),
        ExpressionAttributeValues: Object.fromEntries(keys.map((key, i) => [`:v${i}`, updates[key]])),
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      });
      logger.info('Member permissions updated', { workspaceId, userId, keys });
      return await this.hydrateMember(userId, attributes!);
    } catch (err) {
      if (isConditionalCheckFailed(err)) return null;
      throw err;
    }
  }

  /**
   * False when the target isn't a member. 403 for the owner: the authorizer
   * already refuses that, but they may have become the owner since it looked,
   * and a workspace must never lose its owner.
   */
  async removeMember(workspaceId: string, userId: string): Promise<boolean> {
    try {
      await this.table.delete({
        Key: memberKey(workspaceId, userId),
        ConditionExpression: 'attribute_exists(PK) AND #role <> :owner',
        ExpressionAttributeNames: { '#role': 'role' },
        ExpressionAttributeValues: { ':owner': 'owner' },
      });
      logger.info('Member removed', { workspaceId, userId });
      return true;
    } catch (err) {
      if (!isConditionalCheckFailed(err)) throw err;
      if ((await this.getMember(userId, workspaceId))?.role === 'owner') {
        throw httpError(403, 'FORBIDDEN', "The workspace's owner can't be removed");
      }
      return false;
    }
  }

  /** Deletes the membership whether or not it exists (a user leaving a workspace). */
  async removeMembership(workspaceId: string, userId: string): Promise<void> {
    await this.table.delete({ Key: memberKey(workspaceId, userId) });
    logger.info('Membership removed', { workspaceId, userId });
  }

  /**
   * Joins one MEMBER# item (the ALL_NEW result of an Update, or a read) with
   * its USER# profile for the name/email fields, so a write can
   * return the updated member directly instead of re-querying the roster
   * (an eventually-consistent Query that can race the write itself).
   */
  private async hydrateMember(userId: string, item: Record<string, unknown>): Promise<WorkspaceMember> {
    const profile = await this.table.get({ Key: profileKey(userId) });
    return toWorkspaceMember(userId, item, profile);
  }
}

// Every method writes an entry and a finish line (layer "service", step "MemberService.<method>").
traceMethods(MemberService, logger, 'MemberService');
