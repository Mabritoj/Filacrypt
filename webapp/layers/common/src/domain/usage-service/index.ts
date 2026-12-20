import { getMainTable, type Table } from 'data-layer';
import { omitDynamoKeys } from 'dynamo-utils';
import { createLogger, traceMethods } from 'logger';

const logger = createLogger('usage-service');

export interface UsageEvent {
  id: string;
  spoolId: string;
  workspaceId: string;
  printJobName: string;
  usedWeightG: number;
  durationMin?: number;
  printerId?: string;
  loggedBy: string;
  occurredAt: string;
}

export class UsageService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  /**
   * Usage events are keyed by spool, not nested under a workspace -- callers
   * must confirm the spool belongs to the caller's workspace first.
   */
  async listUsageEvents(spoolId: string): Promise<UsageEvent[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': `SPOOL#${spoolId}`, ':skPrefix': 'EVENT#' },
    });
    return items.map((item) => omitDynamoKeys<UsageEvent>(item));
  }

  /** Deletes every item under the spool's partition (its usage events). */
  async deleteForSpool(spoolId: string): Promise<void> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': `SPOOL#${spoolId}` },
    });
    if (items.length === 0) return;
    await this.table.batchDelete(items.map((item) => ({ PK: item.PK as string, SK: item.SK as string })));
    logger.info('Spool usage events deleted', { spoolId, count: items.length });
  }
}

// Every method writes an entry and a finish line (layer "service", step "UsageService.<method>").
traceMethods(UsageService, logger, 'UsageService');
