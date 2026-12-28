import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { getMainTable, isConditionalCheckFailed, type Table } from 'data-layer';
import { httpError } from 'domain-errors';
import { identifier, parseInput, text, z } from 'input-validation';
import { createLogger, traceMethods } from 'logger';

const logger = createLogger('connection-service');

const MAX_PRINTERS = 50;
const MAX_SLOTS = 16;
/** How often to try again when someone else matches printers at the same moment. */
const MAX_ATTEMPTS = 5;

/** What every key starts with. The permission authorizer tells it from a sign-in token by this. */
const KEY_PREFIX = 'filacrypt_';
const KEY_FORMAT = /^filacrypt_([0-9a-f-]{36})_([0-9a-f]{64})$/;

/**
 * - `waiting`: nobody has said which printer it is yet
 * - `matched`: it is `printerId`
 * - `left_out`: someone left it out, or removed the printer it was
 */
export const MATCH_STATUSES = ['waiting', 'matched', 'left_out'] as const;

/** A printer as a connection sees it, under the connection's own ID for it. */
export interface SeenPrinter {
  id: string;
  name: string;
  slotCount: number;
  slotWord: 'slot' | 'tool';
}

// Matches website/src/api/types/connection.ts.
export interface ConnectionPrinter extends SeenPrinter {
  status: (typeof MATCH_STATUSES)[number];
  printerId?: string;
}

/** A service, such as a Prusa Connect plugin, that may report prints to a workspace. */
export interface Connection {
  id: string;
  workspaceId: string;
  name: string;
  createdBy: string;
  createdAt: string;
  lastUsedAt?: string;
  printers: ConnectionPrinter[];
}

/** What a connection's ID for a printer stands for. */
export type PrinterMatch = ({ status: 'waiting' } & SeenPrinter) | { status: 'matched'; printerId: string } | { status: 'left_out' };

const connectionSchema = z.strictObject({ name: text(80) });
const connectionUpdateSchema = z.strictObject({
  name: text(80).optional(),
  printers: z
    .array(z.strictObject({ id: identifier(), printerId: identifier().nullable() }))
    .max(MAX_PRINTERS)
    .optional(),
});
const reportSchema = z.strictObject({
  printers: z
    .array(
      z.strictObject({
        id: identifier(),
        name: text(80),
        slotCount: z.int().min(1).max(MAX_SLOTS),
        slotWord: z.enum(['slot', 'tool']),
      }),
    )
    .max(MAX_PRINTERS)
    .refine((printers) => new Set(printers.map(({ id }) => id)).size === printers.length, { error: 'names a printer more than once' }),
});

export type ConnectionInput = z.output<typeof connectionSchema>;
export type ConnectionUpdate = z.output<typeof connectionUpdateSchema>;
export type PrinterReport = z.output<typeof reportSchema>;

/**
 * A `CONNECTION#` item. The connection writes `seen` and people write
 * `matches`, so neither can undo what the other just did.
 */
interface ConnectionItem extends Omit<Connection, 'printers'> {
  /** SHA-256 of the key's secret. The secret itself is never stored. */
  secretHash: string;
  seen: SeenPrinter[];
  /** The Filacrypt printer for each of its printers; `null` for one that is left out. */
  matches: Record<string, string | null>;
  /** Goes up with every change to `matches`. */
  matchVersion: number;
}

const partition = (workspaceId: string) => `WORKSPACE#${workspaceId}`;
const connectionKey = (workspaceId: string, connectionId: string) => ({ PK: partition(workspaceId), SK: `CONNECTION#${connectionId}` });

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
const connectionNotFound = () => httpError(404, 'NOT_FOUND', 'Connection not found');

/** Without the hash. A match with a printer that is gone counts as left out. */
function toConnection({ id, workspaceId, name, createdBy, createdAt, lastUsedAt, seen, matches }: ConnectionItem, printerIds: Set<string>): Connection {
  const printers = seen.map((printer): ConnectionPrinter => {
    const printerId = matches[printer.id];
    if (printerId === undefined) return { ...printer, status: 'waiting' };
    return printerId !== null && printerIds.has(printerId) ? { ...printer, status: 'matched', printerId } : { ...printer, status: 'left_out' };
  });
  return { id, workspaceId, name, createdBy, createdAt, ...(lastUsedAt ? { lastUsedAt } : {}), printers };
}

/**
 * Services that act for a workspace instead of a person, each with a key of
 * its own that stops working the moment the connection is deleted.
 *
 * A connection has its own IDs for printers. People match each one to a
 * Filacrypt printer once, or leave it out. `printerIds` below are the
 * workspace's printers, from printer-service: removing one there leaves it out
 * here, with nothing to keep in step.
 */
export class ConnectionService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  toConnectionInput(body: Record<string, unknown>): ConnectionInput {
    return parseInput(connectionSchema, body);
  }

  toConnectionUpdate(body: Record<string, unknown>): ConnectionUpdate {
    return parseInput(connectionUpdateSchema, body);
  }

  toPrinterReport(body: Record<string, unknown>): PrinterReport {
    return parseInput(reportSchema, body);
  }

  /** The new connection and its key. This is the only time anyone sees the key. */
  async createConnection(workspaceId: string, { name }: ConnectionInput, createdBy: string): Promise<{ connection: Connection; key: string }> {
    const id = randomUUID();
    const secret = randomBytes(32).toString('hex');
    const item: ConnectionItem = {
      ...{ id, workspaceId, name, createdBy, createdAt: new Date().toISOString() },
      ...{ secretHash: hash(secret), seen: [], matches: {}, matchVersion: 1 },
    };
    await this.table.put({
      Item: { ...item, ...connectionKey(workspaceId, id), type: 'CONNECTION' },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
    logger.info('Connection created', { workspaceId, connectionId: id });
    return { connection: toConnection(item, new Set()), key: `${KEY_PREFIX}${id}_${secret}` };
  }

  /** Oldest first. */
  async listConnections(workspaceId: string, printerIds: Set<string>): Promise<Connection[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': partition(workspaceId), ':skPrefix': 'CONNECTION#' },
      ConsistentRead: true,
    });
    return items
      .map((item) => toConnection(item as unknown as ConnectionItem, printerIds))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** Whose key this is, or null if it isn't one of this workspace's. */
  async verifyKey(workspaceId: string, authorization: string): Promise<{ id: string; name: string } | null> {
    const [, id, secret] = KEY_FORMAT.exec(authorization.slice('Bearer '.length)) ?? [];
    if (!id) return null;
    const item = (await this.table.get({ Key: connectionKey(workspaceId, id), ConsistentRead: true })) as ConnectionItem | undefined;
    if (!item || !timingSafeEqual(Buffer.from(hash(secret), 'hex'), Buffer.from(item.secretHash, 'hex'))) return null;
    return { id, name: item.name };
  }

  /** Renames a connection, or says which printers its printers are. Printers that aren't mentioned stay as they are. */
  async updateConnection(workspaceId: string, connectionId: string, { name, printers = [] }: ConnectionUpdate, printerIds: Set<string>): Promise<Connection> {
    if (printers.some(({ printerId }) => printerId !== null && !printerIds.has(printerId))) throw httpError(404, 'NOT_FOUND', 'Printer not found');

    for (let attempt = 1; ; attempt++) {
      const item = await this.read(workspaceId, connectionId);
      if (!item) throw connectionNotFound();
      if (printers.some(({ id }) => !item.seen.some((printer) => printer.id === id))) {
        throw httpError(404, 'NOT_FOUND', "This connection doesn't have that printer");
      }
      const changed: ConnectionItem = {
        ...item,
        name: name ?? item.name,
        matches: { ...item.matches, ...Object.fromEntries(printers.map(({ id, printerId }) => [id, printerId])) },
        matchVersion: item.matchVersion + 1,
      };
      const taken = Object.values(changed.matches).filter((printerId) => printerId !== null && printerIds.has(printerId));
      if (new Set(taken).size !== taken.length) throw httpError(400, 'VALIDATION_ERROR', 'Two printers are matched to the same one');

      try {
        await this.table.update({
          Key: connectionKey(workspaceId, connectionId),
          UpdateExpression: 'SET #name = :name, matches = :matches, matchVersion = :next',
          ConditionExpression: 'matchVersion = :version',
          ExpressionAttributeNames: { '#name': 'name' },
          ExpressionAttributeValues: { ':name': changed.name, ':matches': changed.matches, ':next': changed.matchVersion, ':version': item.matchVersion },
        });
        logger.info('Connection updated', { workspaceId, connectionId, matched: printers.length });
        return toConnection(changed, printerIds);
      } catch (err) {
        if (!isConditionalCheckFailed(err) || attempt >= MAX_ATTEMPTS) throw err;
      }
    }
  }

  /** Its key stops working at once. What it reported stays. */
  async deleteConnection(workspaceId: string, connectionId: string): Promise<void> {
    try {
      await this.table.delete({ Key: connectionKey(workspaceId, connectionId), ConditionExpression: 'attribute_exists(PK)' });
    } catch (err) {
      if (isConditionalCheckFailed(err)) throw connectionNotFound();
      throw err;
    }
    logger.info('Connection deleted', { workspaceId, connectionId });
  }

  /** Writes down which printers a connection sees now, and answers what each one is matched to. */
  async reportPrinters(workspaceId: string, connectionId: string, { printers }: PrinterReport, printerIds: Set<string>): Promise<ConnectionPrinter[]> {
    return toConnection(await this.use(workspaceId, connectionId, printers), printerIds).printers;
  }

  /** What a connection's ID for a printer stands for; a 404 for one it never reported. */
  async matchPrinter(workspaceId: string, connectionId: string, id: string): Promise<PrinterMatch> {
    const { matches, seen } = await this.use(workspaceId, connectionId);
    const printerId = matches[id];
    if (printerId) return { status: 'matched', printerId };
    if (printerId === null) return { status: 'left_out' };
    const printer = seen.find((item) => item.id === id);
    if (!printer) throw httpError(404, 'NOT_FOUND', 'Report this printer first');
    return { status: 'waiting', ...printer };
  }

  /** Writes down that a connection was used just now. */
  async markUsed(workspaceId: string, connectionId: string): Promise<void> {
    await this.use(workspaceId, connectionId);
  }

  /** The connection as it is now, marked as used. */
  private async use(workspaceId: string, connectionId: string, seen?: SeenPrinter[]): Promise<ConnectionItem> {
    try {
      const item = await this.table.update({
        Key: connectionKey(workspaceId, connectionId),
        UpdateExpression: `SET lastUsedAt = :now${seen ? ', seen = :seen' : ''}`,
        // Never brings back one that was just deleted.
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeValues: { ':now': new Date().toISOString(), ...(seen ? { ':seen': seen } : {}) },
        ReturnValues: 'ALL_NEW',
      });
      return item as unknown as ConnectionItem;
    } catch (err) {
      if (isConditionalCheckFailed(err)) throw connectionNotFound();
      throw err;
    }
  }

  private async read(workspaceId: string, connectionId: string): Promise<ConnectionItem | undefined> {
    return (await this.table.get({ Key: connectionKey(workspaceId, connectionId), ConsistentRead: true })) as ConnectionItem | undefined;
  }
}

// Every method writes an entry and a finish line (layer "service", step "ConnectionService.<method>").
traceMethods(ConnectionService, logger, 'ConnectionService');
