import { getMainTable, type Table } from 'data-layer';
import { omitDynamoKeys } from 'dynamo-utils';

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
}
