import { getMainTable, isTransactionOutdated, type Table, type TransactOperation } from 'data-layer';
import { httpError } from 'domain-errors';
import { omitDynamoKeys } from 'dynamo-utils';
import { amount, identifier, isDistinct, LIMITS, moment, text, z } from 'input-validation';
import { createLogger, traceMethods } from 'logger';
import { isOtherMaterial, lengthToGrams, roundGrams } from './filament.js';

const logger = createLogger('print-service');

/** How often to try again when a spool's weight moves while a print is being saved. */
const MAX_ATTEMPTS = 5;

export const PRINT_OUTCOMES = ['finished', 'failed', 'cancelled', 'unknown'] as const;
export type PrintOutcome = (typeof PRINT_OUTCOMES)[number];

/**
 * What to know, or to check, about a print's use of a spool:
 * - `already_weighed`: the spool was weighed after the print, so nothing was subtracted
 * - `weighed_during_print`: it was weighed while the print ran, so part may count twice
 * - `spool_changed`: the slot had another spool too during the print
 * - `other_material`: the printer reported a different material
 * - `ran_out`: the print used more than the spool had left
 * - `restarted`: the printer restarted, so some of what it used may be missing
 */
export const PRINT_FLAGS = ['already_weighed', 'weighed_during_print', 'spool_changed', 'other_material', 'ran_out', 'restarted'] as const;
export type PrintFlag = (typeof PRINT_FLAGS)[number];

/** Grams of one slot's filament that came from one spool. */
export interface PrintCharge {
  /** `null` while nobody has said which spool it was. */
  spoolId: string | null;
  usedWeightG: number;
  /** What came off the spool's weight: less than it used if the spool ran out or was weighed since. */
  subtractedWeightG: number;
  lengthMm?: number;
  flags: PrintFlag[];
}

export interface PrintPart {
  slot: number;
  materialType?: string;
  charges: PrintCharge[];
}

export interface Print {
  id: string;
  workspaceId: string;
  printerId: string;
  /** As they were at the time, for a printer that is renamed or removed later. */
  printerName: string;
  /** What the printer calls its slots; absent when it has only one. */
  slotWord?: 'slot' | 'tool';
  name: string;
  outcome: PrintOutcome;
  /** Absent when it isn't known, as on some prints logged by hand. */
  startedAt?: string;
  endedAt: string;
  recordedBy: string;
  /** The connection that reported it; absent for one logged by hand. */
  connectionName?: string;
  recordedAt: string;
  parts: PrintPart[];
}

/** Part of a print that is waiting for someone to say which spool it used. */
export interface WaitingPart {
  printId: string;
  slot: number;
  printerId: string;
  printerName: string;
  slotWord?: 'slot' | 'tool';
  name: string;
  outcome: PrintOutcome;
  usedWeightG: number;
  materialType?: string;
  endedAt: string;
}

/** What a print, or choosing a spool for one, did to a spool's weight. */
export interface SpoolChange {
  spoolId: string;
  name: string;
  fromG: number;
  toG: number;
}

/** The printer a print ran on. */
export interface PrintedOn {
  id: string;
  name: string;
  slotCount: number;
  slotWord: 'slot' | 'tool';
}

const usedSchema = z
  .strictObject({
    slot: z.int().min(1).max(LIMITS.slots),
    grams: amount(LIMITS.weightG).optional(),
    lengthMm: amount(LIMITS.lengthMm).optional(),
    materialType: text(40).optional(),
    spoolId: identifier().optional(),
    tagInstanceUuid: identifier().optional(),
  })
  .refine(({ grams, lengthMm }) => (grams === undefined) !== (lengthMm === undefined), { error: 'needs either grams or lengthMm' });

/** What recording a print takes. */
export const printSchema = z
  .strictObject({
    printId: identifier(),
    printerId: identifier(),
    name: text(300),
    outcome: z.enum(PRINT_OUTCOMES),
    startedAt: moment().optional(),
    endedAt: moment(),
    restarted: z.boolean().optional(),
    used: z
      .array(usedSchema)
      .max(LIMITS.slots)
      .refine((used) => isDistinct(used.map(({ slot }) => slot)), { error: 'names a slot more than once' }),
  })
  .refine(({ startedAt, endedAt }) => startedAt === undefined || startedAt <= endedAt, { error: "can't be before startedAt", path: ['endedAt'] });

/** What choosing a spool for part of a print takes. */
export const assignmentSchema = z
  .strictObject({
    spoolId: identifier(),
    fromSpoolId: identifier().optional(),
    keepWeightG: amount(LIMITS.weightG).optional(),
  })
  .refine(({ spoolId, fromSpoolId }) => spoolId !== fromSpoolId, { error: 'must be another spool than the one it is on', path: ['spoolId'] });

export type PrintInput = z.output<typeof printSchema>;
export type SlotUse = PrintInput['used'][number];
export type AssignmentInput = z.output<typeof assignmentSchema>;

/** A `PRINT#` item. `version` goes up with every change, so two changes at once can't mix. */
interface PrintItem extends Print {
  version: number;
}

/** The spool fields that charging a print reads and writes. */
interface SpoolItem {
  id: string;
  status: string;
  materialType: string;
  materialName: string;
  remainingWeightG: number;
  filamentDiameterMm?: number;
  densityGCm3?: number;
  /** When its weight was last set by hand. */
  weighedAt?: string;
}

/** How much of something was used: a weight, or a length that weighs what the spool says it does. */
interface Amount {
  grams?: number;
  lengthMm?: number;
}

const partition = (workspaceId: string) => `WORKSPACE#${workspaceId}`;
const printKey = (workspaceId: string, printId: string) => ({ PK: partition(workspaceId), SK: `PRINT#${printId}` });
const spoolKey = (workspaceId: string, spoolId: string) => ({ PK: partition(workspaceId), SK: `SPOOL#${spoolId}` });
const waitingKey = (workspaceId: string, printId: string, slot: number) => ({
  PK: partition(workspaceId),
  SK: `NEEDSPOOL#${printId}#${String(slot).padStart(2, '0')}`,
});
/** A print's row in a spool's history. It sorts by when the print ended, however late it was reported. */
const eventKey = ({ id, endedAt }: Print, slot: number, spoolId: string) => ({
  PK: `SPOOL#${spoolId}`,
  SK: `EVENT#${endedAt}#${id}:${slot}`,
});

function toPrint(item: Record<string, unknown>): Print {
  const { version: _version, ...print } = omitDynamoKeys<PrintItem>(item);
  return print;
}

const toChange = (spool: SpoolItem, toG: number): SpoolChange => ({ spoolId: spool.id, name: spool.materialName, fromG: spool.remainingWeightG, toG });

/** Whether the spool's weight was set by hand once the print was over, so that it already counts the print. */
const weighedSince = ({ weighedAt }: SpoolItem, { endedAt }: Print) => weighedAt !== undefined && weighedAt >= endedAt;

/** Takes an amount off a spool. `extraFlags` are what is known about the print, whatever spool it used. */
function charge(print: Print, amount: Amount, reportedMaterial: string | undefined, spool: SpoolItem, leftG: number, extraFlags: PrintFlag[]): PrintCharge {
  const usedWeightG = roundGrams(amount.lengthMm === undefined ? (amount.grams ?? 0) : lengthToGrams(amount.lengthMm, spool));
  const alreadyWeighed = weighedSince(spool, print);
  const subtractedWeightG = alreadyWeighed ? 0 : Math.min(usedWeightG, leftG);
  const weighedDuring = !alreadyWeighed && spool.weighedAt !== undefined && print.startedAt !== undefined && spool.weighedAt > print.startedAt;
  const flags: Partial<Record<PrintFlag, boolean>> = {
    already_weighed: alreadyWeighed,
    weighed_during_print: weighedDuring,
    other_material: isOtherMaterial(reportedMaterial, spool.materialType),
    ran_out: !alreadyWeighed && subtractedWeightG < usedWeightG,
  };
  return {
    spoolId: spool.id,
    usedWeightG,
    subtractedWeightG,
    ...(amount.lengthMm === undefined ? {} : { lengthMm: amount.lengthMm }),
    flags: PRINT_FLAGS.filter((flag) => flags[flag] || extraFlags.includes(flag)),
  };
}

/** The same for a slot whose spool isn't known. Its weight is a guess when only a length was reported. */
function chargeNobody(amount: Amount, reportedMaterial: string | undefined, extraFlags: PrintFlag[]): PrintCharge {
  return {
    spoolId: null,
    usedWeightG: roundGrams(amount.lengthMm === undefined ? (amount.grams ?? 0) : lengthToGrams(amount.lengthMm, { materialType: reportedMaterial })),
    subtractedWeightG: 0,
    ...(amount.lengthMm === undefined ? {} : { lengthMm: amount.lengthMm }),
    flags: extraFlags,
  };
}

/** Sets a spool's weight, as long as it still is what was read. */
function setWeight(workspaceId: string, spool: SpoolItem, remainingWeightG: number, now: string): TransactOperation {
  // One that was put away empty has filament again.
  const refilled = spool.status === 'empty' && remainingWeightG > 0;
  return {
    Update: {
      Key: spoolKey(workspaceId, spool.id),
      UpdateExpression: `SET remainingWeightG = :left, updatedAt = :now${refilled ? ', #status = :stored' : ''}`,
      ConditionExpression: `remainingWeightG = :was AND ${spool.weighedAt === undefined ? 'attribute_not_exists(weighedAt)' : 'weighedAt = :weighedAt'}`,
      ...(refilled ? { ExpressionAttributeNames: { '#status': 'status' } } : {}),
      ExpressionAttributeValues: {
        ':left': remainingWeightG,
        ':now': now,
        ':was': spool.remainingWeightG,
        ...(spool.weighedAt === undefined ? {} : { ':weighedAt': spool.weighedAt }),
        ...(refilled ? { ':stored': 'stored' } : {}),
      },
    },
  };
}

/** A usage event (usage-service's `UsageEvent`), or its removal once the spool has none of the slot left. */
function historyRow(print: Print, { slot, materialType }: Omit<PrintPart, 'charges'>, spoolId: string, charged: PrintCharge | undefined, remainingWeightG: number): TransactOperation {
  const key = eventKey(print, slot, spoolId);
  if (!charged) return { Delete: { Key: key } };
  const minutes = print.startedAt && Math.round((Date.parse(print.endedAt) - Date.parse(print.startedAt)) / 60_000);
  return {
    Put: {
      Item: {
        id: `${print.id}:${slot}`,
        spoolId,
        workspaceId: print.workspaceId,
        remainingWeightG,
        usedWeightG: charged.usedWeightG,
        printId: print.id,
        printJobName: print.name,
        outcome: print.outcome,
        ...(minutes ? { durationMin: minutes } : {}),
        printerId: print.printerId,
        printerName: print.printerName,
        ...(print.slotWord ? { slotWord: print.slotWord } : {}),
        slot,
        ...(charged.flags.length > 0 ? { flags: charged.flags } : {}),
        ...(charged.flags.includes('other_material') ? { reportedMaterial: materialType } : {}),
        loggedBy: print.recordedBy,
        ...(print.connectionName ? { connectionName: print.connectionName } : {}),
        occurredAt: print.endedAt,
        ...key,
        type: 'USAGE_EVENT',
      },
    },
  };
}

/** The part's place in "needs a spool", or its removal once every gram has one. */
function waitingRow(print: Print, { slot, materialType, charges }: PrintPart): TransactOperation {
  const key = waitingKey(print.workspaceId, print.id, slot);
  const waiting = charges.find(({ spoolId }) => spoolId === null);
  if (!waiting) return { Delete: { Key: key } };
  const { id: printId, printerId, printerName, slotWord, name, outcome, endedAt } = print;
  const part: WaitingPart = {
    ...{ printId, slot, printerId, printerName, name, outcome, usedWeightG: waiting.usedWeightG, endedAt },
    ...(slotWord ? { slotWord } : {}),
    ...(materialType ? { materialType } : {}),
  };
  return { Put: { Item: { ...part, ...key, type: 'NEEDSPOOL' } } };
}

/** What stays of a charge when the rest moves away. Someone has looked at it, so it needs no more checking for a changed spool. */
function keep(from: PrintCharge, usedWeightG: number, share: number): PrintCharge {
  const subtractedWeightG = Math.min(from.subtractedWeightG, usedWeightG);
  return {
    ...from,
    usedWeightG,
    subtractedWeightG,
    ...(from.lengthMm === undefined ? {} : { lengthMm: from.lengthMm * share }),
    flags: from.flags.filter((flag) => flag !== 'spool_changed' && !(flag === 'ran_out' && subtractedWeightG === usedWeightG)),
  };
}

/** Two charges for the same slot and spool, as one. */
function combine(a: PrintCharge, b: PrintCharge): PrintCharge {
  return {
    ...a,
    usedWeightG: roundGrams(a.usedWeightG + b.usedWeightG),
    subtractedWeightG: roundGrams(a.subtractedWeightG + b.subtractedWeightG),
    ...(a.lengthMm === undefined || b.lengthMm === undefined ? {} : { lengthMm: a.lengthMm + b.lengthMm }),
    flags: PRINT_FLAGS.filter((flag) => a.flags.includes(flag) || b.flags.includes(flag)),
  };
}

const printChanged = () => httpError(409, 'PRINT_CHANGED', 'This print was just changed. Check it and try again.');

/**
 * What prints used, and of which spool.
 *
 * A print touches its own item, the weight of every spool it used, a row in
 * each one's history and the list of parts that need a spool. All of it is ONE
 * transaction, owned here, that only goes through if the weights are still what
 * was read: nothing is subtracted twice, and no weight someone just set is
 * overwritten. If a weight moved, it reads again and starts over.
 *
 * Rows in a history are usage-service's to read; this is the only other place
 * that writes them.
 */
export class PrintService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  async getPrint(workspaceId: string, printId: string): Promise<Print | null> {
    const item = await this.readPrint(workspaceId, printId);
    return item ? toPrint(item as unknown as Record<string, unknown>) : null;
  }

  /** Every print, the latest first. */
  async listPrints(workspaceId: string): Promise<Print[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': 'PRINT#' },
    });
    return items.map(toPrint).sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  }

  /** The parts of prints that need a spool, the latest first. */
  async listWaiting(workspaceId: string): Promise<WaitingPart[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': 'NEEDSPOOL#' },
      ConsistentRead: true,
    });
    return items.map((item) => omitDynamoKeys<WaitingPart>(item)).sort((a, b) => b.endedAt.localeCompare(a.endedAt) || a.slot - b.slot);
  }

  /** Forgets what is waiting from these printers. The prints themselves stay, and are returned. */
  async stopWaiting(workspaceId: string, printerIds: Set<string>): Promise<Print[]> {
    const parts = (await this.listWaiting(workspaceId)).filter(({ printerId }) => printerIds.has(printerId));
    await this.table.batchDelete(parts.map(({ printId, slot }) => waitingKey(workspaceId, printId, slot)));
    const printIds = [...new Set(parts.map(({ printId }) => printId))];
    return (await this.table.batchGet(printIds.map((printId) => printKey(workspaceId, printId)))).map(toPrint);
  }

  /**
   * Saves a print and takes what it used off its spools. A print that is
   * already saved is returned as it is, with nothing subtracted again.
   * `changes` has every spool it was charged to.
   *
   * `spoolsInSlots` has the spools that were in each slot, in order: the first
   * is charged, and more than one means the spool was changed. A spool the
   * caller names wins; it's a 404 if it doesn't exist. A slot without a spool
   * waits for someone to choose one.
   */
  async recordPrint(
    workspaceId: string,
    { printId, used, restarted, name, outcome, startedAt, endedAt }: PrintInput,
    printer: PrintedOn,
    spoolsInSlots: Map<number, string[]>,
    recordedBy: string,
    connectionName?: string,
  ): Promise<{ print: Print; isNew: boolean; changes: SpoolChange[] }> {
    // Printers may report slots they didn't use.
    const uses = used.filter(({ grams, lengthMm }) => (grams ?? lengthMm ?? 0) > 0).sort((a, b) => a.slot - b.slot);
    const candidates = new Map(uses.map(({ slot, spoolId }) => [slot, spoolId ? [spoolId] : (spoolsInSlots.get(slot) ?? [])]));

    for (let attempt = 1; ; attempt++) {
      const spools = await this.readSpools(workspaceId, [...candidates.values()].flat());
      const now = new Date().toISOString();
      const print: Print = {
        ...{ id: printId, workspaceId, printerId: printer.id, printerName: printer.name, name, outcome, endedAt, recordedBy, recordedAt: now },
        ...(printer.slotCount > 1 ? { slotWord: printer.slotWord } : {}),
        ...(startedAt ? { startedAt } : {}),
        ...(connectionName ? { connectionName } : {}),
        parts: [],
      };

      const left = new Map([...spools.values()].map((spool) => [spool.id, spool.remainingWeightG]));
      const rows: TransactOperation[] = [];
      for (const use of uses) {
        const { slot, materialType, spoolId, grams, lengthMm } = use;
        const inSlot = candidates.get(slot)!;
        // If that spool was deleted since, the part waits: the next one in the slot didn't print it.
        const spool = spools.get(inSlot[0]);
        if (spoolId && !spool) throw httpError(404, 'NOT_FOUND', 'Spool not found');

        const extraFlags: PrintFlag[] = [...(new Set(inSlot).size > 1 ? ['spool_changed' as const] : []), ...(restarted ? ['restarted' as const] : [])];
        const charged = spool
          ? charge(print, { grams, lengthMm }, materialType, spool, left.get(spool.id)!, extraFlags)
          : chargeNobody({ grams, lengthMm }, materialType, extraFlags);
        const part: PrintPart = { slot, ...(materialType ? { materialType } : {}), charges: [charged] };
        print.parts.push(part);

        if (spool) {
          left.set(spool.id, roundGrams(left.get(spool.id)! - charged.subtractedWeightG));
          rows.push(historyRow(print, part, spool.id, charged, left.get(spool.id)!));
        } else {
          rows.push(waitingRow(print, part));
        }
      }
      const charged = new Set(print.parts.flatMap(({ charges }) => charges.map(({ spoolId }) => spoolId)));
      const chargedSpools = [...spools.values()].filter(({ id }) => charged.has(id));

      try {
        await this.table.transactWrite([
          {
            Put: {
              Item: { ...print, version: 1, ...printKey(workspaceId, printId), type: 'PRINT' },
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          ...chargedSpools.map((spool) => setWeight(workspaceId, spool, left.get(spool.id)!, now)),
          ...rows,
        ]);
        logger.info('Print recorded', { workspaceId, printId, printerId: printer.id, outcome, slots: uses.length, waiting: charged.has(null) });
        return { print, isNew: true, changes: chargedSpools.map((spool) => toChange(spool, left.get(spool.id)!)) };
      } catch (err) {
        if (!isTransactionOutdated(err)) throw err;
        const existing = await this.getPrint(workspaceId, printId);
        if (existing) return { print: existing, isNew: false, changes: [] };
        if (attempt >= MAX_ATTEMPTS) throw err;
      }
    }
  }

  /**
   * Says which spool a slot's filament came from: moves it from `fromSpoolId`,
   * or from "needs a spool" without one, to `spoolId`. The spool it leaves gets
   * its grams back and the other one loses them, both together.
   *
   * With `keepWeightG`, that much stays where it was, for a spool that was
   * changed halfway. It says what is left there, not how much to move, so
   * asking for the same thing twice changes nothing the second time.
   */
  async assignSpool(workspaceId: string, printId: string, slot: number, { spoolId, fromSpoolId, keepWeightG = 0 }: AssignmentInput): Promise<{ print: Print; changes: SpoolChange[] }> {
    for (let attempt = 1; ; attempt++) {
      const [print, spools] = await Promise.all([
        this.readPrint(workspaceId, printId),
        this.readSpools(workspaceId, [spoolId, ...(fromSpoolId ? [fromSpoolId] : [])]),
      ]);
      const part = print?.parts.find((item) => item.slot === slot);
      if (!print || !part) throw httpError(404, 'NOT_FOUND', 'Print not found');
      const target = spools.get(spoolId);
      if (!target) throw httpError(404, 'NOT_FOUND', 'Spool not found');

      const from = part.charges.find((item) => item.spoolId === (fromSpoolId ?? null));
      const existing = part.charges.find((item) => item.spoolId === spoolId);
      if (!from || from.usedWeightG <= keepWeightG) {
        if (existing) return { print: toPrint(print as unknown as Record<string, unknown>), changes: [] };
        throw printChanged();
      }

      const now = new Date().toISOString();
      const share = (from.usedWeightG - keepWeightG) / from.usedWeightG;
      const kept = keepWeightG > 0 ? keep(from, keepWeightG, 1 - share) : undefined;
      const operations: TransactOperation[] = [];
      const changes: SpoolChange[] = [];

      // A spool weighed since the print shows what it really has: nothing to give back.
      const source = fromSpoolId ? spools.get(fromSpoolId) : undefined;
      if (source) {
        const givenBack = weighedSince(source, print) ? 0 : from.subtractedWeightG - (kept?.subtractedWeightG ?? 0);
        const sourceLeft = roundGrams(source.remainingWeightG + givenBack);
        changes.push(toChange(source, sourceLeft));
        operations.push(setWeight(workspaceId, source, sourceLeft, now), historyRow(print, part, source.id, kept, sourceLeft));
      }

      const amount = from.lengthMm === undefined ? { grams: from.usedWeightG * share } : { lengthMm: from.lengthMm * share };
      const restarted = from.flags.filter((flag) => flag === 'restarted');
      const moved = charge(print, amount, part.materialType, target, target.remainingWeightG, restarted);
      const charged = existing ? combine(existing, moved) : moved;
      const targetLeft = roundGrams(target.remainingWeightG - moved.subtractedWeightG);
      changes.push(toChange(target, targetLeft));
      operations.push(setWeight(workspaceId, target, targetLeft, now), historyRow(print, part, target.id, charged, targetLeft));

      const charges = [...part.charges.filter((item) => item !== from && item !== existing), ...(kept ? [kept] : []), charged];
      const changed: PrintItem = {
        ...print,
        version: print.version + 1,
        parts: print.parts.map((item) => (item === part ? { ...part, charges } : item)),
      };
      if (!fromSpoolId) operations.push(waitingRow(changed, { ...part, charges }));

      try {
        await this.table.transactWrite([
          {
            Update: {
              Key: printKey(workspaceId, printId),
              UpdateExpression: 'SET parts = :parts, version = :next',
              ConditionExpression: 'version = :version',
              ExpressionAttributeValues: { ':parts': changed.parts, ':next': changed.version, ':version': print.version },
            },
          },
          ...operations,
        ]);
        logger.info('Print moved to a spool', { workspaceId, printId, slot, spoolId, fromSpoolId });
        return { print: toPrint(changed as unknown as Record<string, unknown>), changes };
      } catch (err) {
        if (!isTransactionOutdated(err)) throw err;
        if (attempt >= MAX_ATTEMPTS) throw printChanged();
      }
    }
  }

  private async readPrint(workspaceId: string, printId: string): Promise<PrintItem | undefined> {
    return (await this.table.get({ Key: printKey(workspaceId, printId), ConsistentRead: true })) as PrintItem | undefined;
  }

  private async readSpools(workspaceId: string, spoolIds: string[]): Promise<Map<string, SpoolItem>> {
    if (spoolIds.length === 0) return new Map();
    const items = await this.table.batchGet(spoolIds.map((spoolId) => spoolKey(workspaceId, spoolId)), { ConsistentRead: true });
    return new Map((items as unknown as SpoolItem[]).map((spool) => [spool.id, spool]));
  }
}

// Every method writes an entry and a finish line (layer "service", step "PrintService.<method>").
traceMethods(PrintService, logger, 'PrintService');
