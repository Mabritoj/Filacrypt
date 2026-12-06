import { getMainTable, isConditionalCheckFailed, type Table } from 'data-layer';
import { httpError } from 'domain-errors';
import { omitDynamoKeys } from 'dynamo-utils';
import { createLogger } from 'logger';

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

  /**
   * Picks the updatable settings out of a request body and type-checks them.
   * Unknown keys are ignored; a known key with the wrong type is a 400.
   */
  toUpdateInput(body: Record<string, unknown>): UpdateWorkspaceInput {
    const updates: UpdateWorkspaceInput = {};
    for (const key of ALLOWED_UPDATE_KEYS) {
      if (!(key in body)) continue;
      if (NUMBER_UPDATE_KEYS.includes(key) && typeof body[key] !== 'number') {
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
    correlationId?: string,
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
      logger.info('Workspace updated', { workspaceId, keys, correlationId });
      return { ...WORKSPACE_DEFAULTS, ...omitDynamoKeys<Workspace>(attributes!) };
    } catch (err) {
      if (isConditionalCheckFailed(err)) return null;
      throw err;
    }
  }
}
