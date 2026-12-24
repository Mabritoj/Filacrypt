import { getMainTable, isConditionalCheckFailed, type ItemKey, type Table } from 'data-layer';
import { httpError } from 'domain-errors';
import { isStorableNumber, omitDynamoKeys } from 'dynamo-utils';
import { createLogger, traceMethods } from 'logger';

const logger = createLogger('workspace-service');

export interface Workspace {
  id: string;
  name: string;
  ownerId: string;
  lowStockThresholdG: number;
  defaultDiameterMm: number;
  defaultEmptySpoolWeightG: number;
  defaultPrinterId?: string;
  createdAt: string;
}

export type UpdateWorkspaceInput = Partial<
  Pick<Workspace, 'lowStockThresholdG' | 'defaultDiameterMm' | 'defaultEmptySpoolWeightG' | 'defaultPrinterId'>
>;

/** Older workspace items predate these settings; reads fill them in. */
export const WORKSPACE_DEFAULTS = {
  lowStockThresholdG: 200,
  defaultDiameterMm: 1.75,
  defaultEmptySpoolWeightG: 215,
};

const NUMBER_UPDATE_KEYS: (keyof UpdateWorkspaceInput)[] = [
  'lowStockThresholdG',
  'defaultDiameterMm',
  'defaultEmptySpoolWeightG',
];
const STRING_UPDATE_KEYS: (keyof UpdateWorkspaceInput)[] = ['defaultPrinterId'];
const ALLOWED_UPDATE_KEYS: (keyof UpdateWorkspaceInput)[] = [...NUMBER_UPDATE_KEYS, ...STRING_UPDATE_KEYS];

const workspaceKey = (workspaceId: string) => ({ PK: `WORKSPACE#${workspaceId}`, SK: 'METADATA' });

/** Everything stored under one workspace, ready to delete. */
export interface WorkspacePartition {
  workspaceId: string;
  /** The spools in it -- their usage events live outside the partition. */
  spoolIds: string[];
  keys: ItemKey[];
}

export class WorkspaceService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  async getWorkspace(workspaceId: string): Promise<Workspace | null> {
    const item = await this.table.get({ Key: workspaceKey(workspaceId) });
    if (!item) return null;
    return { ...WORKSPACE_DEFAULTS, ...omitDynamoKeys<Workspace>(item) };
  }

  /** The workspace's display name, or null when it has none or doesn't exist. */
  async getWorkspaceName(workspaceId: string): Promise<string | null> {
    const item = await this.table.get({ Key: workspaceKey(workspaceId) });
    return (item?.name as string | undefined) ?? null;
  }

  /**
   * Makes `newOwnerId` the owner, as ONE transaction over two items -- a
   * deliberate cross-item write, owned here because the two must never
   * diverge:
   *
   * - METADATA.ownerId, and
   * - the new owner's MEMBER# item, which is what PermissionAuthorizer
   *   actually reads. Moving only ownerId would leave the "new owner" with
   *   role: 'member' and lock everyone out of ownerOnly routes for good.
   *
   * The member update is conditioned on the membership existing, so a bogus
   * newOwnerId fails the whole transaction instead of creating a phantom
   * item. filamentPermissions is removed: owner access is implicit and full.
   */
  async transferOwnership(workspaceId: string, newOwnerId: string): Promise<void> {
    await this.table.transactWrite([
      {
        Update: {
          Key: workspaceKey(workspaceId),
          UpdateExpression: 'SET ownerId = :newOwnerId',
          ExpressionAttributeValues: { ':newOwnerId': newOwnerId },
        },
      },
      {
        Update: {
          Key: { PK: `WORKSPACE#${workspaceId}`, SK: `MEMBER#${newOwnerId}` },
          UpdateExpression: 'SET #role = :owner REMOVE filamentPermissions',
          ExpressionAttributeNames: { '#role': 'role' },
          ExpressionAttributeValues: { ':owner': 'owner' },
          ConditionExpression: 'attribute_exists(PK)',
        },
      },
    ]);
    logger.info('Workspace ownership transferred', { workspaceId, newOwnerId });
  }

  /** Reads every item under the workspace (metadata, members, spools). */
  async loadPartition(workspaceId: string): Promise<WorkspacePartition> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': `WORKSPACE#${workspaceId}` },
    });
    return {
      workspaceId,
      spoolIds: items
        .map((item) => item.SK as string)
        .filter((sk) => sk.startsWith('SPOOL#'))
        .map((sk) => sk.replace('SPOOL#', '')),
      keys: items.map((item) => ({ PK: item.PK as string, SK: item.SK as string })),
    };
  }

  /** Deletes everything `loadPartition` found: the workspace is gone. */
  async deletePartition(partition: WorkspacePartition): Promise<void> {
    await this.table.batchDelete(partition.keys);
    logger.info('Workspace deleted', { workspaceId: partition.workspaceId, items: partition.keys.length });
  }

  /**
   * The settings a PATCH body changes, type-checked. Any key that isn't an
   * updatable setting is a 400, so a typo fails loudly instead of being a
   * silent no-op.
   */
  toUpdateInput(body: Record<string, unknown>): UpdateWorkspaceInput {
    const updates: UpdateWorkspaceInput = {};
    for (const key of Object.keys(body) as (keyof UpdateWorkspaceInput)[]) {
      if (!ALLOWED_UPDATE_KEYS.includes(key)) {
        throw httpError(400, 'VALIDATION_ERROR', `Unrecognized field: ${key}`);
      }
      if (NUMBER_UPDATE_KEYS.includes(key) && !isStorableNumber(body[key])) {
        throw httpError(400, 'VALIDATION_ERROR', `${key} must be a number`);
      }
      if (STRING_UPDATE_KEYS.includes(key) && typeof body[key] !== 'string') {
        throw httpError(400, 'VALIDATION_ERROR', `${key} must be a string`);
      }
      (updates as Record<string, unknown>)[key] = body[key];
    }
    return updates;
  }

  /** Null when the workspace doesn't exist. With nothing to change, it's a plain read. */
  async updateWorkspace(
    workspaceId: string,
    updates: UpdateWorkspaceInput,
  ): Promise<Workspace | null> {
    const keys = Object.keys(updates) as (keyof UpdateWorkspaceInput)[];
    if (keys.length === 0) return this.getWorkspace(workspaceId);

    try {
      const attributes = await this.table.update({
        Key: workspaceKey(workspaceId),
        UpdateExpression: `SET ${keys.map((_key, i) => `#k${i} = :v${i}`).join(', ')}`,
        ExpressionAttributeNames: Object.fromEntries(keys.map((key, i) => [`#k${i}`, key])),
        ExpressionAttributeValues: Object.fromEntries(keys.map((key, i) => [`:v${i}`, updates[key]])),
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      });
      logger.info('Workspace updated', { workspaceId, keys });
      return { ...WORKSPACE_DEFAULTS, ...omitDynamoKeys<Workspace>(attributes!) };
    } catch (err) {
      if (isConditionalCheckFailed(err)) return null;
      throw err;
    }
  }
}

// Every method writes an entry and a finish line (layer "service", step "WorkspaceService.<method>").
traceMethods(WorkspaceService, logger, 'WorkspaceService');
