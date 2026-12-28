import { createHash } from 'crypto';
import { getMainTable, isConditionalCheckFailed, type Table } from 'data-layer';
import { omitDynamoKeys } from 'dynamo-utils';
import { identifier, parseInput, z } from 'input-validation';
import { createLogger, traceMethods } from 'logger';

const logger = createLogger('notification-service');

/**
 * - needs_spool: a print is recorded, and part of it has no spool
 * - low_stock: a print took a spool below the workspace's threshold
 * - check_print: something about a print means it may be on the wrong spool
 */
export const NOTIFICATION_KINDS = ['needs_spool', 'low_stock', 'check_print'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** What a print can be flagged with that someone should look at. The other flags explain themselves. */
export const CHECK_REASONS = ['spool_changed', 'other_material', 'restarted'] as const;
export type CheckReason = (typeof CHECK_REASONS)[number];

/** Who hears about each kind: members who can do something about it, by the filament permission that takes. */
export const AUDIENCE = { needs_spool: 'update', low_stock: 'read', check_print: 'update' } as const satisfies Record<NotificationKind, string>;

/** What happened, with the names as they were then. */
type Content =
  | { kind: 'needs_spool'; printId: string; printName: string; printerName: string }
  | { kind: 'low_stock'; spoolId: string; spoolName: string; remainingWeightG: number }
  | { kind: 'check_print'; printId: string; printName: string; printerName: string; spoolId: string; spoolName: string; reasons: CheckReason[] };

/** One that people can be told about. Its ID is the same for everyone who gets it. */
export type NewNotification = Content & { id: string; workspaceId: string; createdAt: string };

/** One person's. `done`: somebody dealt with it, so nobody else has to. */
export type Notification = NewNotification & { read: boolean; done: boolean };

/** Which kinds a person gets. */
export type NotificationSettings = Record<NotificationKind, boolean>;

/** What a print did to a spool. */
interface SpoolChange {
  spoolId: string;
  name: string;
  fromG: number;
  toG: number;
}

/** What this needs to know about a print. */
interface PrintFacts {
  id: string;
  workspaceId: string;
  name: string;
  printerName: string;
  recordedAt: string;
  parts: { charges: { spoolId: string | null; flags: readonly string[] }[] }[];
}

const DAYS_KEPT = 90;
const MAX_LISTED = 100;

const readSchema = z.strictObject({ readIds: z.array(identifier()).min(1).max(MAX_LISTED) });
const settingsSchema = z.strictObject({
  needs_spool: z.boolean().optional(),
  low_stock: z.boolean().optional(),
  check_print: z.boolean().optional(),
} satisfies Record<NotificationKind, unknown>);

const partition = (userId: string) => `USER#${userId}`;
const notificationKey = (userId: string, id: string) => ({ PK: partition(userId), SK: `NOTIFICATION#${id}` });
const settingsKey = (userId: string) => ({ PK: partition(userId), SK: 'NOTIFICATIONSETTINGS' });

/** Sorts by when it was made. The same kind, moment and subject always give the same ID, so one can be found again. */
const notificationId = (createdAt: string, kind: NotificationKind, subject: string) =>
  `${createdAt}-${createHash('sha256').update(`${kind}#${subject}`).digest('hex').slice(0, 16)}`;

/** The ID of the notification that this print needs a spool. */
export const needsSpoolId = ({ id, recordedAt }: Pick<PrintFacts, 'id' | 'recordedAt'>) => notificationId(recordedAt, 'needs_spool', id);

/** Whether part of the print has no spool yet. */
export const needsSpool = ({ parts }: Pick<PrintFacts, 'parts'>) => parts.some(({ charges }) => charges.some(({ spoolId }) => spoolId === null));

/** What a new print gives people to look at: at most one of each kind, and nothing for an ordinary one. */
export function notificationsForPrint(print: PrintFacts, changes: SpoolChange[]): NewNotification[] {
  const { id: printId, workspaceId, name: printName, printerName, recordedAt: createdAt } = print;
  const about = { workspaceId, createdAt, printId, printName, printerName };
  const found: NewNotification[] = [];
  if (needsSpool(print)) found.push({ ...about, id: needsSpoolId(print), kind: 'needs_spool' });

  const charges = print.parts.flatMap((part) => part.charges);
  const flagged = charges.filter(({ spoolId, flags }) => spoolId !== null && CHECK_REASONS.some((reason) => flags.includes(reason)));
  const spool = changes.find(({ spoolId }) => spoolId === flagged[0]?.spoolId);
  if (spool) {
    found.push({
      ...about,
      id: notificationId(createdAt, 'check_print', printId),
      kind: 'check_print',
      spoolId: spool.spoolId,
      spoolName: spool.name,
      reasons: CHECK_REASONS.filter((reason) => flagged.some(({ flags }) => flags.includes(reason))),
    });
  }
  return found;
}

/** One for each spool that just went below the threshold. A spool that was below it already isn't news. */
export function notificationsForLowStock(workspaceId: string, changes: SpoolChange[], thresholdG: number, createdAt: string): NewNotification[] {
  return changes
    .filter(({ fromG, toG }) => fromG >= thresholdG && toG < thresholdG)
    .map(({ spoolId, name, toG }) => ({
      ...{ id: notificationId(createdAt, 'low_stock', spoolId), workspaceId, createdAt },
      ...{ kind: 'low_stock', spoolId, spoolName: name, remainingWeightG: toG },
    }));
}

function toNotification(item: Record<string, unknown>): Notification {
  const { readAt, doneAt, expiresAt: _expiresAt, ...notification } = omitDynamoKeys<NewNotification & { readAt?: string; doneAt?: string; expiresAt: number }>(item);
  // What someone else dealt with needs no attention either.
  return { ...notification, read: Boolean(readAt ?? doneAt), done: Boolean(doneAt) };
}

/** Every kind is on until the person turns it off, also one that was added later. */
const toSettings = (item: Record<string, unknown> | undefined) =>
  Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, item?.[kind] !== false])) as NotificationSettings;

/**
 * What people are told about, each in their own list. Everyone has their own
 * copy, so what one person has read says nothing about the others. DynamoDB
 * removes them after 90 days (`expiresAt`).
 */
export class NotificationService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  toReadIds(body: Record<string, unknown>): string[] {
    return parseInput(readSchema, body).readIds;
  }

  toSettingsUpdate(body: Record<string, unknown>): Partial<NotificationSettings> {
    return parseInput(settingsSchema, body);
  }

  /**
   * Puts a notification in the list of each of these people who wants that
   * kind. Returns who got it. One person's failure doesn't keep it from others.
   */
  async create(notification: NewNotification, userIds: string[]): Promise<string[]> {
    const { id, workspaceId, kind, createdAt } = notification;
    const settings = await this.table.batchGet(userIds.map(settingsKey));
    const turnedOff = new Set(settings.filter((item) => !toSettings(item)[kind]).map(({ PK }) => PK));
    const expiresAt = Math.floor(Date.parse(createdAt) / 1000) + DAYS_KEPT * 24 * 60 * 60;
    return this.forEach(
      userIds.filter((userId) => !turnedOff.has(partition(userId))),
      'Notification created',
      { workspaceId, kind, id },
      (userId) => this.table.put({ Item: { ...notification, expiresAt, ...notificationKey(userId, id), type: 'NOTIFICATION' } }),
    );
  }

  /** Marks one as dealt with, for everyone who has it. Returns whose list that changed. */
  async finish(id: string, workspaceId: string, userIds: string[]): Promise<string[]> {
    return this.forEach(userIds, 'Notification done', { workspaceId, id }, (userId) =>
      this.table.update({
        Key: notificationKey(userId, id),
        UpdateExpression: 'SET doneAt = :now',
        ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(doneAt)',
        ExpressionAttributeValues: { ':now': new Date().toISOString() },
      }),
    );
  }

  /** The newest ones first, at most 100, with how many of those are unread. */
  async list(userId: string, workspaceId?: string): Promise<{ notifications: Notification[]; unreadCount: number }> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': partition(userId), ':skPrefix': 'NOTIFICATION#' },
      ScanIndexForward: false,
      ConsistentRead: true,
    });
    // DynamoDB can take a day or two to remove what has expired.
    const now = Date.now() / 1000;
    const notifications = items
      .filter((item) => (item.expiresAt as number) > now && (workspaceId === undefined || item.workspaceId === workspaceId))
      .slice(0, MAX_LISTED)
      .map(toNotification);
    return { notifications, unreadCount: notifications.filter(({ read }) => !read).length };
  }

  /** Marks these as read in the person's own list. One that isn't there is skipped. */
  async markRead(userId: string, ids: string[]): Promise<void> {
    const readAt = new Date().toISOString();
    await Promise.all(
      [...new Set(ids)].map(async (id) => {
        try {
          await this.table.update({
            Key: notificationKey(userId, id),
            UpdateExpression: 'SET readAt = :now',
            ConditionExpression: 'attribute_exists(PK)',
            ExpressionAttributeValues: { ':now': readAt },
          });
        } catch (err) {
          if (!isConditionalCheckFailed(err)) throw err;
        }
      }),
    );
  }

  async getSettings(userId: string): Promise<NotificationSettings> {
    return toSettings(await this.table.get({ Key: settingsKey(userId), ConsistentRead: true }));
  }

  async updateSettings(userId: string, updates: Partial<NotificationSettings>): Promise<NotificationSettings> {
    const kinds = NOTIFICATION_KINDS.filter((kind) => updates[kind] !== undefined);
    if (kinds.length === 0) return this.getSettings(userId);
    const item = await this.table.update({
      Key: settingsKey(userId),
      UpdateExpression: `SET #type = :type, ${kinds.map((kind) => `${kind} = :${kind}`).join(', ')}`,
      ExpressionAttributeNames: { '#type': 'type' },
      ExpressionAttributeValues: { ':type': 'NOTIFICATIONSETTINGS', ...Object.fromEntries(kinds.map((kind) => [`:${kind}`, updates[kind]])) },
      ReturnValues: 'ALL_NEW',
    });
    logger.info('Notification settings updated', { userId, kinds });
    return toSettings(item);
  }

  /** Everything of a person whose account is going, their settings included. */
  async deleteForUser(userId: string): Promise<void> {
    await this.deleteWhere(userId, 'NOTIFICATION', () => true);
  }

  /** What a person was told about a workspace they are leaving. */
  async deleteFromWorkspace(userId: string, workspaceId: string): Promise<void> {
    await this.deleteWhere(userId, 'NOTIFICATION#', (item) => item.workspaceId === workspaceId);
  }

  private async deleteWhere(userId: string, skPrefix: string, matches: (item: Record<string, unknown>) => boolean): Promise<void> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': partition(userId), ':skPrefix': skPrefix },
      ConsistentRead: true,
    });
    const keys = items.filter(matches).map(({ PK, SK }) => ({ PK: PK as string, SK: SK as string }));
    await this.table.batchDelete(keys);
    logger.info('Notifications deleted', { userId, count: keys.length });
  }

  /** Does the same for several people at once. Returns for whom it worked; a failure is logged, not thrown. */
  private async forEach(userIds: string[], message: string, details: object, change: (userId: string) => Promise<unknown>): Promise<string[]> {
    const results = await Promise.allSettled(userIds.map(change));
    const errors = results.flatMap((result) => (result.status === 'rejected' && !isConditionalCheckFailed(result.reason) ? [(result.reason as Error)?.message] : []));
    if (errors.length > 0) logger.error(`${message}, but not for everyone`, { ...details, errors });
    const changed = userIds.filter((_userId, i) => results[i].status === 'fulfilled');
    if (changed.length > 0) logger.info(message, { ...details, people: changed.length });
    return changed;
  }
}

// Every method writes an entry and a finish line (layer "service", step "NotificationService.<method>").
traceMethods(NotificationService, logger, 'NotificationService');
