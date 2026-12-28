import { randomUUID } from 'crypto';
import { getMainTable, isConditionalCheckFailed, isTransactionOutdated, type Table, type TransactOperation } from 'data-layer';
import { httpError } from 'domain-errors';
import { omitDynamoKeys } from 'dynamo-utils';
import { identifier, parseInput, text, z } from 'input-validation';
import { createLogger, traceMethods } from 'logger';

const logger = createLogger('printer-service');

export const MAX_SLOTS = 16;
/** How many earlier spools `getSlot` lists, and how many loads it looks back through for them. */
const RECENT_SPOOLS = 10;
const RECENT_LOADS = 50;

export const SLOT_WORDS = ['slot', 'tool'] as const;

// Matches website/src/api/types/printer.ts.
export interface Printer {
  id: string;
  workspaceId: string;
  name: string;
  slotCount: number;
  /** What this printer calls its slots. */
  slotWord: (typeof SLOT_WORDS)[number];
  createdAt: string;
  updatedAt: string;
}

/** The spool in a slot. Slots are numbered from 1. */
export interface LoadedSlot {
  slot: number;
  spoolId: string;
  loadedAt: string;
  loadedBy: string;
}

export interface PrinterWithSlots extends Printer {
  /** Only the slots that have a spool, in order. */
  slots: LoadedSlot[];
}

export interface SlotDetails {
  loaded: LoadedSlot | null;
  /** Spools that were in this slot before, most recent first. Some may be deleted by now. */
  recentSpoolIds: string[];
}

const printerSchema = z.strictObject({
  name: text(80),
  slotCount: z.int().min(1).max(MAX_SLOTS),
  slotWord: z.enum(SLOT_WORDS),
});
const printerUpdateSchema = printerSchema.partial();
const loadSchema = z
  .strictObject({
    spoolId: identifier().optional(),
    expectedSpoolId: identifier().nullable().optional(),
    tagInstanceUuid: identifier().optional(),
  })
  .refine(({ spoolId, tagInstanceUuid }) => (spoolId === undefined) !== (tagInstanceUuid === undefined), { error: 'needs either spoolId or tagInstanceUuid' })
  .refine(({ tagInstanceUuid, expectedSpoolId }) => tagInstanceUuid === undefined || expectedSpoolId === undefined, {
    error: "can't go with tagInstanceUuid",
    path: ['expectedSpoolId'],
  });

export type PrinterInput = z.output<typeof printerSchema>;
export type PrinterUpdate = z.output<typeof printerUpdateSchema>;
/** The spool to load. With `expectedSpoolId` (null for empty), only if that is what the slot holds. */
export interface LoadInput {
  spoolId: string;
  expectedSpoolId?: string | null;
}
/** The tag a printer read on the spool in a slot. */
export interface TagInput {
  tagInstanceUuid: string;
}

/** A `SLOT#` item: what is in a slot now. */
interface SlotItem extends LoadedSlot {
  printerId: string;
}

/** The spool fields that loading reads and writes. */
interface SpoolItem {
  id: string;
  status: string;
  remainingWeightG: number;
  loadedInPrinterId?: string;
  loadedInSlot?: number;
}

const paddedSlot = (slot: number) => String(slot).padStart(2, '0');
const partition = (workspaceId: string) => `WORKSPACE#${workspaceId}`;
const printerKey = (workspaceId: string, printerId: string) => ({ PK: partition(workspaceId), SK: `PRINTER#${printerId}` });
const spoolKey = (workspaceId: string, spoolId: string) => ({ PK: partition(workspaceId), SK: `SPOOL#${spoolId}` });
const slotKey = (workspaceId: string, printerId: string, slot: number) => ({
  PK: partition(workspaceId),
  SK: `SLOT#${printerId}#${paddedSlot(slot)}`,
});
/** The tag a printer last read in a slot. */
const tagKey = (workspaceId: string, printerId: string, slot: number) => ({
  PK: partition(workspaceId),
  SK: `SLOTTAG#${printerId}#${paddedSlot(slot)}`,
});
/**
 * Now, or just after `earlier` if that isn't in the past yet. A slot's load
 * records are keyed and sorted by moment, and the clocks of two servers differ.
 */
const momentAfter = (earlier = '1970-01-01') => new Date(Math.max(Date.now(), Date.parse(earlier) + 1)).toISOString();

const loadPrefix = (printerId: string, slot: number) => `LOAD#${printerId}#${paddedSlot(slot)}#`;

const toLoadedSlot = ({ slot, spoolId, loadedAt, loadedBy }: SlotItem): LoadedSlot => ({ slot, spoolId, loadedAt, loadedBy });

const printerNotFound = () => httpError(404, 'NOT_FOUND', 'Printer not found');
const slotChanged = () => httpError(409, 'SLOT_CHANGED', 'This slot was just changed. Check what is in it and try again.');

/** The slots a printer has beyond `count`, in its own words: "slot 4", "tools 4 and 5". */
function slotList(word: string, slots: number[]): string {
  if (slots.length === 1) return `${word} ${slots[0]}`;
  return `${word}s ${slots.slice(0, -1).join(', ')} and ${slots.at(-1)}`;
}

/** Empties the slot, as long as it still holds this spool. */
function freeSlot(workspaceId: string, { printerId, slot, spoolId, loadedAt }: SlotItem): TransactOperation {
  return {
    Delete: {
      Key: slotKey(workspaceId, printerId, slot),
      ConditionExpression: 'spoolId = :spoolId AND loadedAt = :loadedAt',
      ExpressionAttributeValues: { ':spoolId': spoolId, ':loadedAt': loadedAt },
    },
  };
}

/** Writes down when the spool left the slot. */
function endLoad(workspaceId: string, { printerId, slot, spoolId, loadedAt }: SlotItem, now: string): TransactOperation {
  return {
    Update: {
      Key: { PK: partition(workspaceId), SK: loadPrefix(printerId, slot) + loadedAt },
      UpdateExpression: 'SET unloadedAt = :now',
      ConditionExpression: 'spoolId = :spoolId',
      ExpressionAttributeValues: { ':now': now, ':spoolId': spoolId },
    },
  };
}

/**
 * The spool's side of leaving a slot. It is `stored` again, or `empty` with
 * nothing left; a status someone chose while it was loaded stays. Where it's
 * stored is never asked for: `storageLocation` stays what it was.
 */
function unloadedSpool(workspaceId: string, slot: SlotItem, spool: SpoolItem | undefined, now: string): TransactOperation[] {
  if (!spool) return [];
  const status = spool.status === 'in_use' ? (spool.remainingWeightG > 0 ? 'stored' : 'empty') : spool.status;
  return [
    {
      Update: {
        Key: spoolKey(workspaceId, spool.id),
        UpdateExpression: 'SET #status = :status, updatedAt = :now REMOVE loadedInPrinterId, loadedInSlot',
        ConditionExpression: 'loadedInPrinterId = :printerId AND loadedInSlot = :slot',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':status': status, ':now': now, ':printerId': slot.printerId, ':slot': slot.slot },
      },
    },
  ];
}

/** Refuses the transaction if any of the slots `from` to `to` has a spool by then. */
function checkEmpty(workspaceId: string, printerId: string, from: number, to: number): TransactOperation[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({
    ConditionCheck: { Key: slotKey(workspaceId, printerId, from + i), ConditionExpression: 'attribute_not_exists(PK)' },
  }));
}

/**
 * Printers, and which spool is in which of their slots.
 *
 * What is in a slot is written down in three places that must agree: the slot,
 * the spool (`loadedInPrinterId`, `loadedInSlot`, `status`) and the dated load
 * record. So every change is ONE transaction over all of them, owned here, and
 * each write in it depends on what was read: two people changing the same slot
 * can't leave a spool in two places. The second gets a 409.
 */
export class PrinterService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  toPrinterInput(body: Record<string, unknown>): PrinterInput {
    return parseInput(printerSchema, body);
  }

  toPrinterUpdate(body: Record<string, unknown>): PrinterUpdate {
    return parseInput(printerUpdateSchema, body);
  }

  toLoadInput(body: Record<string, unknown>): LoadInput | TagInput {
    return parseInput(loadSchema, body) as LoadInput | TagInput;
  }

  /** The slot number in a path. */
  toSlotNumber(value: string): number {
    const slot = /^\d{1,2}$/.test(value) ? Number(value) : 0;
    if (slot < 1 || slot > MAX_SLOTS) {
      throw httpError(400, 'VALIDATION_ERROR', `The slot must be a whole number from 1 to ${MAX_SLOTS}`);
    }
    return slot;
  }

  /** Every printer with what is loaded in it, oldest first. */
  async listPrinters(workspaceId: string): Promise<PrinterWithSlots[]> {
    const read = (prefix: string) =>
      this.table.query({
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': prefix },
        ConsistentRead: true,
      });
    const [printers, slots] = await Promise.all([read('PRINTER#'), read('SLOT#')]);
    return printers
      .map((item) => omitDynamoKeys<Printer>(item))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((printer) => ({
        ...printer,
        slots: (slots as unknown as SlotItem[]).filter((slot) => slot.printerId === printer.id).map(toLoadedSlot),
      }));
  }

  /** Only their IDs, for checking whether a printer is still here. */
  async listPrinterIds(workspaceId: string): Promise<Set<string>> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': 'PRINTER#' },
      ConsistentRead: true,
    });
    return new Set(items.map(({ id }) => id as string));
  }

  async getPrinter(workspaceId: string, printerId: string): Promise<Printer | null> {
    const item = await this.table.get({ Key: printerKey(workspaceId, printerId), ConsistentRead: true });
    return item ? omitDynamoKeys<Printer>(item) : null;
  }

  async createPrinter(workspaceId: string, input: PrinterInput): Promise<PrinterWithSlots> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const printer: Printer = { ...input, id, workspaceId, createdAt: now, updatedAt: now };
    await this.table.put({
      Item: { ...printer, ...printerKey(workspaceId, id), type: 'PRINTER' },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
    logger.info('Printer created', { workspaceId, printerId: id });
    return { ...printer, slots: [] };
  }

  /**
   * Changes a printer's name, word or number of slots. Slots can only go when
   * they are empty (409 SLOTS_IN_USE); the transaction checks that they still
   * are, so a spool loaded at the same moment is never left in a slot that
   * doesn't exist.
   */
  async updatePrinter(workspaceId: string, printerId: string, updates: PrinterUpdate): Promise<PrinterWithSlots> {
    const [printer, slots] = await Promise.all([this.getPrinter(workspaceId, printerId), this.readSlots(workspaceId, printerId)]);
    if (!printer) throw printerNotFound();

    const changes = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
    if (Object.keys(changes).length === 0) return { ...printer, slots: slots.map(toLoadedSlot) };

    const slotCount = updates.slotCount ?? printer.slotCount;
    const inUse = slots.filter(({ slot }) => slot > slotCount).map(({ slot }) => slot);
    if (inUse.length > 0) {
      const which = slotList(updates.slotWord ?? printer.slotWord, inUse);
      throw httpError(409, 'SLOTS_IN_USE', `Unload ${which} before removing ${inUse.length === 1 ? 'it' : 'them'}.`);
    }

    const values: Record<string, unknown> = { ...changes, updatedAt: new Date().toISOString() };
    const keys = Object.keys(values);
    await this.transact([
      {
        Update: {
          Key: printerKey(workspaceId, printerId),
          UpdateExpression: `SET ${keys.map((_key, i) => `#k${i} = :v${i}`).join(', ')}`,
          ExpressionAttributeNames: Object.fromEntries(keys.map((key, i) => [`#k${i}`, key])),
          ExpressionAttributeValues: {
            ...Object.fromEntries(keys.map((key, i) => [`:v${i}`, values[key]])),
            ':slotCount': printer.slotCount,
          },
          ConditionExpression: 'slotCount = :slotCount',
        },
      },
      ...checkEmpty(workspaceId, printerId, slotCount + 1, printer.slotCount),
    ]);
    logger.info('Printer updated', { workspaceId, printerId, keys: Object.keys(changes) });
    return { ...printer, ...values, slots: slots.map(toLoadedSlot) } as PrinterWithSlots;
  }

  /**
   * Removes a printer for good and unloads its spools, in one transaction.
   * Their weights and histories stay as they are. Its load records go too,
   * afterwards: a failure there leaves records nothing can reach, so it's only
   * logged.
   */
  async deletePrinter(workspaceId: string, printerId: string): Promise<string[]> {
    const [printer, slots] = await Promise.all([this.getPrinter(workspaceId, printerId), this.readSlots(workspaceId, printerId)]);
    if (!printer) throw printerNotFound();

    const spools = await this.readSpools(workspaceId, slots.map(({ spoolId }) => spoolId));
    const now = new Date().toISOString();
    const loaded = new Set(slots.map(({ slot }) => slot));
    const empty = Array.from({ length: printer.slotCount }, (_, i) => i + 1).filter((slot) => !loaded.has(slot));

    await this.transact([
      {
        Delete: {
          Key: printerKey(workspaceId, printerId),
          ConditionExpression: 'slotCount = :slotCount',
          ExpressionAttributeValues: { ':slotCount': printer.slotCount },
        },
      },
      ...slots.flatMap((slot) => [freeSlot(workspaceId, slot), ...unloadedSpool(workspaceId, slot, spools.get(slot.spoolId), now)]),
      ...empty.flatMap((slot) => checkEmpty(workspaceId, printerId, slot, slot)),
    ]);
    logger.info('Printer deleted', { workspaceId, printerId, unloaded: slots.length });

    try {
      const records = await Promise.all(
        [`LOAD#${printerId}#`, `SLOTTAG#${printerId}#`].map((skPrefix) =>
          this.table.query({
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
            ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': skPrefix },
          }),
        ),
      );
      await this.table.batchDelete(records.flat().map(({ PK, SK }) => ({ PK: PK as string, SK: SK as string })));
    } catch (err) {
      logger.error('Printer deleted but its load records were not', { workspaceId, printerId, error: (err as Error)?.message });
    }
    return slots.map(({ spoolId }) => spoolId);
  }

  /** What is in a slot, and what was in it before. */
  async getSlot(workspaceId: string, printerId: string, slot: number): Promise<SlotDetails> {
    const [, current, loads] = await Promise.all([
      this.requireSlot(workspaceId, printerId, slot),
      this.readSlot(workspaceId, printerId, slot),
      this.table.queryFirst({
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
        ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': loadPrefix(printerId, slot) },
        ScanIndexForward: false,
        Limit: RECENT_LOADS,
      }),
    ]);
    const spoolIds = new Set(loads.map((load) => load.spoolId as string));
    if (current) spoolIds.delete(current.spoolId);
    return { loaded: current ? toLoadedSlot(current) : null, recentSpoolIds: [...spoolIds].slice(0, RECENT_SPOOLS) };
  }

  /**
   * The spools that were in a slot between two moments, in the order they were
   * there. When the slot was empty at `from`, that is whatever was loaded
   * later: someone may only have said so once the print was running.
   */
  async spoolsInSlot(workspaceId: string, printerId: string, slot: number, from: string, to: string): Promise<string[]> {
    const prefix = loadPrefix(printerId, slot);
    const [[atStart], later] = await Promise.all([
      this.table.queryFirst({
        KeyConditionExpression: 'PK = :pk AND SK BETWEEN :first AND :from',
        ExpressionAttributeValues: { ':pk': partition(workspaceId), ':first': prefix, ':from': prefix + from },
        ScanIndexForward: false,
        Limit: 1,
        ConsistentRead: true,
      }),
      this.table.query({
        KeyConditionExpression: 'PK = :pk AND SK BETWEEN :from AND :to',
        ExpressionAttributeValues: { ':pk': partition(workspaceId), ':from': prefix + from, ':to': prefix + to },
        ConsistentRead: true,
      }),
    ]);
    const wasThere = (load: Record<string, unknown> | undefined) => load !== undefined && (load.unloadedAt === undefined || (load.unloadedAt as string) > from);
    return [...new Set([atStart, ...later].filter(wasThere).map((load) => load!.spoolId as string))];
  }

  /**
   * Puts a spool in a slot. It leaves the slot it was in, if any, and the spool
   * that was in this slot is unloaded. With `expectedSpoolId` (null for empty),
   * a slot that holds something else by now is a 409 instead.
   *
   * Like the other ways to change a slot, it answers with every spool it moved:
   * none when there was nothing to do.
   */
  async loadSpool(
    workspaceId: string,
    printerId: string,
    slot: number,
    { spoolId, expectedSpoolId }: LoadInput,
    loadedBy: string,
  ): Promise<{ loaded: LoadedSlot; movedSpoolIds: string[] }> {
    const [, spools, current] = await Promise.all([
      this.requireSlot(workspaceId, printerId, slot),
      this.readSpools(workspaceId, [spoolId]),
      this.readSlot(workspaceId, printerId, slot),
    ]);
    const spool = spools.get(spoolId);
    if (!spool) throw httpError(404, 'NOT_FOUND', 'Spool not found');
    if (current?.spoolId === spoolId) return { loaded: toLoadedSlot(current), movedSpoolIds: [] };
    if (expectedSpoolId !== undefined && expectedSpoolId !== (current?.spoolId ?? null)) throw slotChanged();

    const [previous, replaced] = await Promise.all([
      this.readSlotOf(workspaceId, spool),
      current ? this.readSpools(workspaceId, [current.spoolId]) : undefined,
    ]);

    const now = momentAfter(current?.loadedAt);
    const loaded: SlotItem = { printerId, slot, spoolId, loadedAt: now, loadedBy };
    const wasLoaded = spool.loadedInPrinterId !== undefined;
    await this.transact([
      {
        ConditionCheck: {
          Key: printerKey(workspaceId, printerId),
          ConditionExpression: 'slotCount >= :slot',
          ExpressionAttributeValues: { ':slot': slot },
        },
      },
      {
        Put: {
          Item: { ...loaded, ...slotKey(workspaceId, printerId, slot), type: 'SLOT' },
          ...(current
            ? {
                ConditionExpression: 'spoolId = :spoolId AND loadedAt = :loadedAt',
                ExpressionAttributeValues: { ':spoolId': current.spoolId, ':loadedAt': current.loadedAt },
              }
            : { ConditionExpression: 'attribute_not_exists(PK)' }),
        },
      },
      {
        Put: {
          Item: { printerId, slot, spoolId, loadedAt: now, PK: partition(workspaceId), SK: loadPrefix(printerId, slot) + now, type: 'LOAD' },
        },
      },
      {
        Update: {
          Key: spoolKey(workspaceId, spoolId),
          UpdateExpression: 'SET loadedInPrinterId = :printerId, loadedInSlot = :slot, #status = :inUse, updatedAt = :now',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':printerId': printerId,
            ':slot': slot,
            ':inUse': 'in_use',
            ':now': now,
            ...(wasLoaded ? { ':wasIn': spool.loadedInPrinterId } : {}),
            ...(wasLoaded && spool.loadedInSlot !== undefined ? { ':wasInSlot': spool.loadedInSlot } : {}),
          },
          ConditionExpression: [
            'attribute_exists(PK)',
            wasLoaded ? 'loadedInPrinterId = :wasIn' : 'attribute_not_exists(loadedInPrinterId)',
            wasLoaded && spool.loadedInSlot !== undefined ? 'loadedInSlot = :wasInSlot' : 'attribute_not_exists(loadedInSlot)',
          ].join(' AND '),
        },
      },
      ...(previous ? [freeSlot(workspaceId, previous), endLoad(workspaceId, previous, now)] : []),
      ...(current
        ? [endLoad(workspaceId, current, now), ...unloadedSpool(workspaceId, current, replaced?.get(current.spoolId), now)]
        : []),
    ]);
    logger.info('Spool loaded', { workspaceId, printerId, slot, spoolId, replaced: current?.spoolId, movedFrom: previous?.printerId });
    return { loaded: toLoadedSlot(loaded), movedSpoolIds: [spoolId, ...(current ? [current.spoolId] : [])] };
  }

  /**
   * Puts the spool in a slot whose tag a printer read there: `spoolId`, or
   * nothing when it isn't clear which spool that is. A printer may read the
   * same tag again at any time, so that never takes out what someone put in the
   * slot since.
   */
  async loadByTag(
    workspaceId: string,
    printerId: string,
    slot: number,
    tagInstanceUuid: string,
    spoolId: string | undefined,
    loadedBy: string,
  ): Promise<{ loaded: LoadedSlot | null; movedSpoolIds: string[] }> {
    const key = tagKey(workspaceId, printerId, slot);
    const tag = tagInstanceUuid.toLowerCase();
    const [last, current] = await Promise.all([this.table.get({ Key: key, ConsistentRead: true }), this.readSlot(workspaceId, printerId, slot)]);
    if (current && last?.tagInstanceUuid === tag) return { loaded: toLoadedSlot(current), movedSpoolIds: [] };

    const result = spoolId
      ? await this.loadSpool(workspaceId, printerId, slot, { spoolId }, loadedBy)
      : { loaded: null, movedSpoolIds: await this.unloadSlot(workspaceId, printerId, slot) };
    await this.table.put({ Item: { printerId, slot, tagInstanceUuid: tag, ...key, type: 'SLOTTAG' } });
    return result;
  }

  /** Empties a slot; nothing happens if it is empty. With `expectedSpoolId`, any other spool in it is a 409. */
  async unloadSlot(workspaceId: string, printerId: string, slot: number, expectedSpoolId?: string): Promise<string[]> {
    const [, current] = await Promise.all([
      this.requireSlot(workspaceId, printerId, slot),
      this.readSlot(workspaceId, printerId, slot),
    ]);
    if (!current) return [];
    if (expectedSpoolId !== undefined && expectedSpoolId !== current.spoolId) throw slotChanged();
    await this.unload(workspaceId, current);
    return [current.spoolId];
  }

  /** Takes a spool out of whatever slot it is in, so it can be deleted. */
  async unloadSpool(workspaceId: string, spoolId: string): Promise<void> {
    const spool = (await this.readSpools(workspaceId, [spoolId])).get(spoolId);
    if (!spool) return;
    const slot = await this.readSlotOf(workspaceId, spool);
    if (slot) {
      await this.unload(workspaceId, slot);
      return;
    }
    // Says it's loaded, but no slot has it: from before printers existed.
    try {
      await this.table.update({
        Key: spoolKey(workspaceId, spoolId),
        UpdateExpression: 'REMOVE loadedInPrinterId, loadedInSlot',
        ConditionExpression: 'attribute_exists(PK)',
      });
    } catch (err) {
      if (!isConditionalCheckFailed(err)) throw err;
    }
  }

  private async unload(workspaceId: string, slot: SlotItem): Promise<void> {
    const spools = await this.readSpools(workspaceId, [slot.spoolId]);
    const now = new Date().toISOString();
    await this.transact([
      freeSlot(workspaceId, slot),
      endLoad(workspaceId, slot, now),
      ...unloadedSpool(workspaceId, slot, spools.get(slot.spoolId), now),
    ]);
    logger.info('Spool unloaded', { workspaceId, printerId: slot.printerId, slot: slot.slot, spoolId: slot.spoolId });
  }

  /** The printer, if it has this slot; a 404 otherwise. */
  private async requireSlot(workspaceId: string, printerId: string, slot: number): Promise<Printer> {
    const printer = await this.getPrinter(workspaceId, printerId);
    if (!printer) throw printerNotFound();
    if (slot > printer.slotCount) throw httpError(404, 'NOT_FOUND', `This printer has no ${printer.slotWord} ${slot}`);
    return printer;
  }

  private async readSlot(workspaceId: string, printerId: string, slot: number): Promise<SlotItem | undefined> {
    return (await this.table.get({ Key: slotKey(workspaceId, printerId, slot), ConsistentRead: true })) as SlotItem | undefined;
  }

  private async readSlots(workspaceId: string, printerId: string): Promise<SlotItem[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': `SLOT#${printerId}#` },
      ConsistentRead: true,
    });
    return items as unknown as SlotItem[];
  }

  /** The slot a spool says it is in, if that slot agrees. */
  private async readSlotOf(workspaceId: string, spool: SpoolItem): Promise<SlotItem | undefined> {
    if (spool.loadedInPrinterId === undefined || spool.loadedInSlot === undefined) return undefined;
    const slot = await this.readSlot(workspaceId, spool.loadedInPrinterId, spool.loadedInSlot);
    return slot?.spoolId === spool.id ? slot : undefined;
  }

  private async readSpools(workspaceId: string, spoolIds: string[]): Promise<Map<string, SpoolItem>> {
    if (spoolIds.length === 0) return new Map();
    const items = await this.table.batchGet(spoolIds.map((spoolId) => spoolKey(workspaceId, spoolId)), { ConsistentRead: true });
    return new Map((items as unknown as SpoolItem[]).map((spool) => [spool.id, spool]));
  }

  private async transact(operations: TransactOperation[]): Promise<void> {
    try {
      await this.table.transactWrite(operations);
    } catch (err) {
      if (isTransactionOutdated(err)) throw slotChanged();
      throw err;
    }
  }
}

// Every method writes an entry and a finish line (layer "service", step "PrinterService.<method>").
traceMethods(PrinterService, logger, 'PrinterService');
