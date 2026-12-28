import { randomUUID } from 'crypto';
import { getMainTable, type Table } from 'data-layer';
import { omitDynamoKeys } from 'dynamo-utils';
import { createLogger, traceMethods } from 'logger';

const logger = createLogger('usage-service');

// Matches website/src/api/types/spool.ts's UsageEvent interface exactly.
export interface UsageEvent {
  id: string;
  spoolId: string;
  workspaceId: string;
  /** What was left after this event. Absent only on events from before it was recorded. */
  remainingWeightG?: number;
  /**
   * How much went since the event before: negative when some was added back,
   * absent on the first event, when the spool was added.
   */
  usedWeightG?: number;
  /** The print it came from. Absent when the weight was set by hand. */
  printId?: string;
  printJobName?: string;
  outcome?: 'finished' | 'failed' | 'cancelled' | 'unknown';
  durationMin?: number;
  printerId?: string;
  /** The printer as it was called then. */
  printerName?: string;
  /** What it calls its slots; absent when it has only one. */
  slotWord?: 'slot' | 'tool';
  slot?: number;
  /** What to know or check about it; see print-service. */
  flags?: ('already_weighed' | 'weighed_during_print' | 'spool_changed' | 'other_material' | 'ran_out' | 'restarted')[];
  /** The connection that reported the print; absent for one logged by hand. */
  connectionName?: string;
  /** What the printer said the material was, when it isn't the spool's (`other_material`). */
  reportedMaterial?: string;
  loggedBy: string;
  occurredAt: string;
}

/** A spool's weight at one moment, and who set it. */
export interface WeightRecord {
  workspaceId: string;
  spoolId: string;
  remainingWeightG: number;
  /** Leave out when the spool was just added. */
  previousWeightG?: number;
  loggedBy: string;
}

/** Keeps float noise (868.3 - 700.1) out of a stored difference. */
const roundGrams = (grams: number) => Math.round(grams * 100) / 100;

/**
 * Works out again what was left after each event, and what each weigh-in
 * found missing. What was stored is right only until a print turns up late,
 * or is moved to another spool: then every event after it has changed too.
 */
function replay(events: UsageEvent[]): UsageEvent[] {
  // A print can be from before its spool was added here. It comes after that
  // day, or there'd be nothing to take it from, unless the spool was weighed then.
  const added = events.findIndex(({ printId, usedWeightG }) => printId === undefined && usedWeightG === undefined);
  const early = events.slice(0, Math.max(added, 0));
  const isCounted = ({ flags }: UsageEvent) => !flags?.includes('already_weighed');
  const ordered =
    added > 0
      ? [...early.filter((event) => !isCounted(event)), events[added], ...early.filter(isCounted), ...events.slice(added + 1)]
      : events;

  let left: number | undefined;
  return ordered.map((event) => {
    if (event.printId !== undefined) {
      if (left === undefined) return event;
      left = Math.max(0, roundGrams(left - (event.usedWeightG ?? 0)));
      return { ...event, remainingWeightG: left };
    }
    const before = left;
    left = event.remainingWeightG;
    if (before === undefined || left === undefined || event.usedWeightG === undefined) return event;
    return { ...event, usedWeightG: roundGrams(before - left) };
  });
}

export class UsageService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  /**
   * Usage events are keyed by spool, not nested under a workspace -- callers
   * must confirm the spool belongs to the caller's workspace first. Oldest first.
   */
  async listUsageEvents(spoolId: string): Promise<UsageEvent[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': `SPOOL#${spoolId}`, ':skPrefix': 'EVENT#' },
    });
    return replay(items.map((item) => omitDynamoKeys<UsageEvent>(item)));
  }

  /** Adds the spool's new weight to its history. The caller has already saved it to the spool. */
  async recordWeight({ workspaceId, spoolId, remainingWeightG, previousWeightG, loggedBy }: WeightRecord): Promise<UsageEvent> {
    const event: UsageEvent = {
      id: randomUUID(),
      spoolId,
      workspaceId,
      remainingWeightG,
      ...(previousWeightG === undefined ? {} : { usedWeightG: roundGrams(previousWeightG - remainingWeightG) }),
      loggedBy,
      occurredAt: new Date().toISOString(),
    };
    await this.table.put({
      // The timestamp comes first in the key, so history reads back oldest first.
      Item: { ...event, PK: `SPOOL#${spoolId}`, SK: `EVENT#${event.occurredAt}#${event.id}`, type: 'USAGE_EVENT' },
    });
    logger.info('Spool weight recorded', { workspaceId, spoolId });
    return event;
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
