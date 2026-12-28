import { httpError } from 'domain-errors';
import { createLogger, traceMethods } from 'logger';
import { MemberService } from 'member-service';
import { NotificationService } from 'notification-service';
import { WorkspaceService } from 'workspace-service';
import { UsageService } from 'usage-service';
import { UserService, type UserProfile } from 'user-service';

const logger = createLogger('account-service');

/** Spools whose history is deleted at once, so a large workspace doesn't outlast the request. */
const SPOOLS_AT_ONCE = 10;

export type WorkspaceResolution = { action: 'reassign'; newOwnerId: string } | { action: 'delete' };

/** A workspace the user owns with other members: deleting the account needs a decision for it. */
export interface DeletionImpactWorkspace {
  workspaceId: string;
  name: string;
  members: { userId: string; name: string; role: string }[];
}

export interface UserAndWorkspaces {
  user: UserProfile;
  workspaceIds: string[];
}

export interface AccountServiceDeps {
  memberService?: MemberService;
  workspaceService?: WorkspaceService;
  usageService?: UsageService;
  userService?: UserService;
  notificationService?: NotificationService;
}

/**
 * Domain Facade over the services an account spans. Its subordinates are
 * injected through the constructor (defaulting to real instances), so the
 * dependency is explicit and each can be mocked. It coordinates; every write
 * still goes through the service that owns the data.
 */
export class AccountService {
  private readonly members: MemberService;
  private readonly workspaces: WorkspaceService;
  private readonly usage: UsageService;
  private readonly users: UserService;
  private readonly notifications: NotificationService;

  constructor({ memberService, workspaceService, usageService, userService, notificationService }: AccountServiceDeps = {}) {
    this.members = memberService ?? new MemberService();
    this.workspaces = workspaceService ?? new WorkspaceService();
    this.usage = usageService ?? new UsageService();
    this.users = userService ?? new UserService();
    this.notifications = notificationService ?? new NotificationService();
  }

  /**
   * The profile plus every workspace the user belongs to; null until sign-up
   * is complete. `consistentProfile` reads the profile strongly consistently
   * (the workspace list comes from GSI1, which can only be read eventually
   * consistently).
   */
  async getUserAndWorkspaces(
    userId: string,
    { consistentProfile = false }: { consistentProfile?: boolean } = {},
  ): Promise<UserAndWorkspaces | null> {
    // In parallel: this runs on every app load. The workspace query is wasted
    // only for a user who hasn't signed up yet, which happens once.
    const [user, workspaceIds] = await Promise.all([
      this.users.getProfile(userId, { consistent: consistentProfile }),
      this.members.listWorkspaceIdsForUser(userId),
    ]);
    if (!user) return null;
    return { user, workspaceIds };
  }

  /**
   * The workspaces that need a reassign-or-delete decision before the account
   * can go: ones the user OWNS that have OTHER members. Each lists those other
   * members, for choosing a new owner.
   */
  async getDeletionImpact(userId: string): Promise<DeletionImpactWorkspace[]> {
    const workspaceIds = await this.members.listWorkspaceIdsForUser(userId);
    const result: DeletionImpactWorkspace[] = [];

    for (const workspaceId of workspaceIds) {
      const members = await this.members.listMemberRecords(workspaceId);
      const self = members.find((member) => member.userId === userId);
      if (self?.role !== 'owner' || members.length <= 1) continue;

      const name = (await this.workspaces.getWorkspaceName(workspaceId)) ?? 'Workspace';
      const others = await Promise.all(
        members
          .filter((member) => member.userId !== userId)
          .map(async (member) => ({
            userId: member.userId,
            name: (await this.users.getDisplayName(member.userId)) ?? 'Unknown user',
            role: member.role,
          })),
      );

      result.push({ workspaceId, name, members: others });
    }

    return result;
  }

  /**
   * Checks a `DELETE /me` body's `workspaceResolutions` against the impact:
   * every impacted workspace needs `delete`, or `reassign` to one of its
   * other members. Throws 400 RESOLUTION_REQUIRED (listing every workspace
   * still missing one), or 400 VALIDATION_ERROR for a bad newOwnerId.
   */
  toResolutions(impact: DeletionImpactWorkspace[], body: Record<string, unknown>): Record<string, WorkspaceResolution> {
    const supplied = (body.workspaceResolutions ?? {}) as Record<string, { action?: unknown; newOwnerId?: unknown } | undefined>;
    const resolutions: Record<string, WorkspaceResolution> = {};
    const missing: string[] = [];

    for (const workspace of impact) {
      const raw = supplied[workspace.workspaceId];
      if (!raw || (raw.action !== 'reassign' && raw.action !== 'delete')) {
        missing.push(workspace.workspaceId);
        continue;
      }
      if (raw.action === 'delete') {
        resolutions[workspace.workspaceId] = { action: 'delete' };
        continue;
      }
      const newOwnerId = typeof raw.newOwnerId === 'string' ? raw.newOwnerId : '';
      if (!workspace.members.some((member) => member.userId === newOwnerId)) {
        throw httpError(
          400,
          'VALIDATION_ERROR',
          `newOwnerId for workspace ${workspace.workspaceId} must be an existing member`,
        );
      }
      resolutions[workspace.workspaceId] = { action: 'reassign', newOwnerId };
    }

    if (missing.length > 0) {
      throw httpError(
        400,
        'RESOLUTION_REQUIRED',
        'Choose reassign or delete for every workspace you own with other members',
        { workspaceIds: missing },
      );
    }
    return resolutions;
  }

  /**
   * Deletes everything the account owns in DynamoDB: leaves (or deletes, or
   * hands over) each workspace, then removes the profile and the username
   * reservation. Returns false, touching nothing, when the user doesn't exist.
   *
   * Not a transaction: each step is its own write, so a failure part-way
   * leaves the steps before it done.
   */
  async deleteAccountData(
    userId: string,
    resolutions: Record<string, WorkspaceResolution> = {},
  ): Promise<boolean> {
    const username = await this.users.getUsername(userId);
    if (username === null) return false;

    const workspaceIds = await this.members.listWorkspaceIdsForUser(userId);
    for (const workspaceId of workspaceIds) {
      await this.leaveWorkspace(userId, workspaceId, resolutions[workspaceId]);
    }

    await this.notifications.deleteForUser(userId);
    await this.users.deleteProfile(userId, username);
    logger.info('Account data deleted', { userId, workspaces: workspaceIds.length });
    return true;
  }

  /**
   * - Sole member: the workspace goes with them.
   * - Owner with other members: apply the resolution (delete the workspace,
   *   or transfer ownership and then leave).
   * - Anyone else: just leave.
   */
  private async leaveWorkspace(
    userId: string,
    workspaceId: string,
    resolution: WorkspaceResolution | undefined,
  ): Promise<void> {
    const members = await this.members.listMemberRecords(workspaceId);

    if (members.length <= 1) {
      await this.deleteWorkspace(workspaceId, members);
      return;
    }

    const self = members.find((member) => member.userId === userId);
    if (self?.role === 'owner') {
      if (!resolution) {
        // Unreachable via the API -- toResolutions requires one for every
        // owned multi-member workspace. Failing loudly beats silently picking
        // a new owner if a future caller skips that check.
        throw new Error(`No resolution supplied for owned workspace ${workspaceId}`);
      }
      if (resolution.action === 'delete') {
        await this.deleteWorkspace(workspaceId, members);
        return;
      }
      await this.workspaces.transferOwnership(workspaceId, resolution.newOwnerId);
    }

    await this.members.removeMembership(workspaceId, userId);
  }

  /** What lives outside the workspace partition first (usage events, what members were told), then the partition itself. */
  private async deleteWorkspace(workspaceId: string, members: { userId: string }[]): Promise<void> {
    const partition = await this.workspaces.loadPartition(workspaceId);
    for (let i = 0; i < partition.spoolIds.length; i += SPOOLS_AT_ONCE) {
      await Promise.all(partition.spoolIds.slice(i, i + SPOOLS_AT_ONCE).map((spoolId) => this.usage.deleteForSpool(spoolId)));
    }
    await Promise.all(members.map(({ userId }) => this.notifications.deleteFromWorkspace(userId, workspaceId)));
    await this.workspaces.deletePartition(partition);
  }
}

// Every method writes an entry and a finish line (layer "service", step "AccountService.<method>").
traceMethods(AccountService, logger, 'AccountService');
