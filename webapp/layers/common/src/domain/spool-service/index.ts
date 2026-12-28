import { randomUUID } from 'crypto';
import { getMainTable, isConditionalCheckFailed, type Table } from 'data-layer';
import { httpError } from 'domain-errors';
import { isStorableNumber, omitDynamoKeys } from 'dynamo-utils';
import { createLogger, traceMethods } from 'logger';
import { colorFamily, type ColorFamily } from './color-family.js';

export { COLOR_FAMILIES, colorFamily, type ColorFamily } from './color-family.js';

const logger = createLogger('spool-service');

export const SPOOL_STATUSES = ['in_use', 'stored', 'empty', 'archived'] as const;

// Matches website/src/api/types/spool.ts's Spool interface exactly.
export interface Spool {
  id: string;
  workspaceId: string;
  brand: string;
  materialType: string;
  materialName: string;
  tags: string[];
  certifications?: string[];
  colorHex?: string;
  netWeightG: number;
  actualNetWeightG?: number;
  emptyContainerWeightG?: number;
  remainingWeightG: number;
  filamentDiameterMm: number;
  densityGCm3?: number;
  totalLengthMm?: number;
  minNozzleTempC?: number;
  maxNozzleTempC?: number;
  preheatTempC?: number;
  minBedTempC?: number;
  maxBedTempC?: number;
  minChamberTempC?: number;
  maxChamberTempC?: number;
  idealChamberTempC?: number;
  maxVolumetricFlowMm3s?: number;
  partCoolingFanPct?: number;
  dryingTempC?: number;
  dryingTimeMin?: number;
  purchasePriceCents?: number;
  purchaseCurrency?: string;
  purchasedAt?: string;
  vendor?: string;
  storageLocation?: string;
  status: (typeof SPOOL_STATUSES)[number];
  /** Where it is loaded. printer-service writes both, together with the slot itself. */
  loadedInPrinterId?: string;
  loadedInSlot?: number;
  /** When its weight was last set by hand. A print from before then doesn't count against it. */
  weighedAt?: string;
  openedAt?: string;
  brandUuid?: string;
  materialUuid?: string;
  packageUuid?: string;
  instanceUuid?: string;
  gtin?: string;
  batchLot?: string;
  serial?: string;
  manufacturedAt?: string;
  countryOfOrigin?: string;
  tag?: {
    uid: string;
    standard: string;
    writeProtection: string;
    healthy: boolean;
    lastScannedAt?: string;
    lastWrittenAt?: string;
    memoryUsedBytes?: number;
    memoryTotalBytes?: number;
  };
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type NewSpool = Omit<Spool, 'id' | 'createdAt' | 'updatedAt'>;

/** A create request's fields: everything except what the server derives. */
export type SpoolInput = Omit<NewSpool, 'workspaceId' | 'addedBy' | 'loadedInPrinterId' | 'loadedInSlot' | 'weighedAt'>;

/** A PATCH's changes. `null` clears an optional field. */
export type SpoolUpdate = { [Key in keyof Spool]?: Spool[Key] | null };

/** A PATCH, and what the spool must still weigh for it to go through. */
export interface SpoolChange {
  updates: SpoolUpdate;
  expectedRemainingWeightG?: number;
}

/** A saved update, with the spool as it was just before. */
export interface UpdatedSpool {
  spool: Spool;
  previous: Spool;
}

const REQUIRED_STRING_FIELDS = ['brand', 'materialType', 'materialName', 'status'] as const;
const REQUIRED_NUMBER_FIELDS = ['netWeightG', 'remainingWeightG', 'filamentDiameterMm'] as const;

const NUMBER_UPDATE_KEYS: (keyof Spool)[] = [
  'netWeightG',
  'actualNetWeightG',
  'emptyContainerWeightG',
  'remainingWeightG',
  'filamentDiameterMm',
  'densityGCm3',
  'totalLengthMm',
  'minNozzleTempC',
  'maxNozzleTempC',
  'preheatTempC',
  'minBedTempC',
  'maxBedTempC',
  'minChamberTempC',
  'maxChamberTempC',
  'idealChamberTempC',
  'maxVolumetricFlowMm3s',
  'partCoolingFanPct',
  'dryingTempC',
  'dryingTimeMin',
  'purchasePriceCents',
];

const STRING_UPDATE_KEYS: (keyof Spool)[] = [
  'brand',
  'materialType',
  'materialName',
  'colorHex',
  'purchaseCurrency',
  'purchasedAt',
  'vendor',
  'storageLocation',
  'status',
  'openedAt',
  'brandUuid',
  'materialUuid',
  'packageUuid',
  'instanceUuid',
  'gtin',
  'batchLot',
  'serial',
  'manufacturedAt',
  'countryOfOrigin',
];

const ARRAY_UPDATE_KEYS: (keyof Spool)[] = ['tags', 'certifications'];

const ALLOWED_UPDATE_KEYS: (keyof Spool)[] = [...NUMBER_UPDATE_KEYS, ...STRING_UPDATE_KEYS, ...ARRAY_UPDATE_KEYS];

/** What a create request may set: the updatable fields plus the NFC tag record. */
const CREATE_KEYS: (keyof Spool)[] = [...ALLOWED_UPDATE_KEYS, 'tag'];

/** Every spool has these, so an update can change them but not clear them. */
const REQUIRED_KEYS: (keyof Spool)[] = [...REQUIRED_STRING_FIELDS, ...REQUIRED_NUMBER_FIELDS, 'tags'];

const spoolKey = (workspaceId: string, spoolId: string) => ({ PK: `WORKSPACE#${workspaceId}`, SK: `SPOOL#${spoolId}` });

const validationError = (message: string) => httpError(400, 'VALIDATION_ERROR', message);

/** A 400 unless `value` is one the field can hold. Creating and updating share it. */
function assertFieldType(key: keyof Spool, value: unknown): void {
  if (NUMBER_UPDATE_KEYS.includes(key) && !isStorableNumber(value)) {
    throw validationError(`${key} must be a number`);
  }
  if (STRING_UPDATE_KEYS.includes(key) && typeof value !== 'string') {
    throw validationError(`${key} must be a string`);
  }
  if (key === 'status' && !SPOOL_STATUSES.some((status) => status === value)) {
    throw validationError(`status must be one of: ${SPOOL_STATUSES.join(', ')}`);
  }
  if (ARRAY_UPDATE_KEYS.includes(key) && !(Array.isArray(value) && value.every((entry) => typeof entry === 'string'))) {
    throw validationError(`${key} must be an array of strings`);
  }
  if (key === 'tag' && (typeof value !== 'object' || value === null || Array.isArray(value))) {
    throw validationError('tag must be an object');
  }
}

/** Search filters; all optional, combined with AND. */
export interface SpoolFilters {
  colorFamily?: ColorFamily;
  materialType?: string;
  tag?: string;
  brand?: string;
  nameContains?: string;
  diameterMm?: number;
  storageLocation?: string;
  status?: string;
  lowStockOnly?: boolean;
}

/** The fields a search returns: enough to describe a spool, not every column. */
export interface SpoolSummary {
  id: string;
  brand: string;
  materialType: string;
  materialName: string;
  colorHex?: string;
  tags: string[];
  filamentDiameterMm: number;
  remainingWeightG: number;
  netWeightG: number;
  status: string;
  storageLocation?: string;
}

/** Totals across every spool in a workspace. */
export interface InventorySummary {
  spoolCount: number;
  totalRemainingG: number;
  brandCount: number;
  lowStockCount: number;
  byMaterial: Record<string, number>;
}

const DIAMETER_TOLERANCE_MM = 0.05;

function toSummary(spool: Spool): SpoolSummary {
  return {
    id: spool.id,
    brand: spool.brand,
    materialType: spool.materialType,
    materialName: spool.materialName,
    colorHex: spool.colorHex,
    tags: spool.tags ?? [],
    filamentDiameterMm: spool.filamentDiameterMm,
    remainingWeightG: spool.remainingWeightG,
    netWeightG: spool.netWeightG,
    status: spool.status,
    storageLocation: spool.storageLocation,
  };
}

function includesCI(haystack: string | undefined, needle: string): boolean {
  return (haystack ?? '').toLowerCase().includes(needle.toLowerCase());
}

/**
 * Only materialType, status and tag can push into DynamoDB. The rest need
 * behaviour a FilterExpression cannot express: hue arithmetic, case-insensitive
 * substrings (DynamoDB's contains() is case-sensitive), numeric tolerance, and
 * a threshold that lives on the workspace record rather than the spool.
 */
function pushdownFilter(filters: SpoolFilters): {
  FilterExpression?: string;
  ExpressionAttributeNames?: Record<string, string>;
  values: Record<string, unknown>;
} {
  const clauses: string[] = [];
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};

  if (filters.materialType) {
    clauses.push('materialType = :materialType');
    values[':materialType'] = filters.materialType;
  }
  if (filters.status) {
    // `status` is a DynamoDB reserved word.
    clauses.push('#status = :status');
    names['#status'] = 'status';
    values[':status'] = filters.status;
  }
  if (filters.tag) {
    clauses.push('contains(tags, :tag)');
    values[':tag'] = filters.tag;
  }

  if (clauses.length === 0) return { values };
  return {
    FilterExpression: clauses.join(' AND '),
    ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
    values,
  };
}

export class SpoolService {
  private readonly table: Table;

  constructor({ table }: { table?: Table } = {}) {
    this.table = table ?? getMainTable();
  }

  async listSpools(workspaceId: string): Promise<Spool[]> {
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: { ':pk': `WORKSPACE#${workspaceId}`, ':skPrefix': 'SPOOL#' },
    });
    return items.map((item) => omitDynamoKeys<Spool>(item));
  }

  /** Scoped to the workspace: a spool from another workspace reads as null. */
  async getSpool(workspaceId: string, spoolId: string): Promise<Spool | null> {
    const item = await this.table.get({ Key: spoolKey(workspaceId, spoolId) });
    if (!item) return null;
    return omitDynamoKeys<Spool>(item);
  }

  /**
   * The spool each OpenPrintTag instance UUID belongs to. One that no spool
   * has, or more than one, is left out: a copied tag doesn't say which it is.
   */
  async findByTags(workspaceId: string, instanceUuids: string[]): Promise<Map<string, Spool>> {
    if (instanceUuids.length === 0) return new Map();
    const spools = await this.listSpools(workspaceId);
    return new Map(
      instanceUuids.flatMap((uuid) => {
        const found = spools.filter(({ instanceUuid }) => instanceUuid?.toLowerCase() === uuid.toLowerCase());
        return found.length === 1 ? [[uuid, found[0]] as const] : [];
      }),
    );
  }

  /**
   * Validates a create request body, type-checks every field it sets and keeps
   * only known spool fields.
   * Everything else is dropped: the server-derived `workspaceId`, `addedBy`,
   * `id` and timestamps, and any key that isn't a Spool field -- including
   * the table's own `PK`/`SK`/`type`, which would otherwise redirect the write.
   */
  toSpoolInput(body: Record<string, unknown>): SpoolInput {
    for (const field of REQUIRED_STRING_FIELDS) {
      if (typeof body[field] !== 'string' || !body[field]) {
        throw validationError(`${field} is required`);
      }
    }
    for (const field of REQUIRED_NUMBER_FIELDS) {
      if (typeof body[field] !== 'number') {
        throw validationError(`${field} is required and must be a number`);
      }
    }
    if (!Array.isArray(body.tags)) {
      throw validationError('tags is required and must be an array');
    }

    const keys = CREATE_KEYS.filter((key) => key in body);
    for (const key of keys) assertFieldType(key, body[key]);
    return Object.fromEntries(keys.map((key) => [key, body[key]])) as unknown as SpoolInput;
  }

  async createSpool(workspaceId: string, addedBy: string, input: SpoolInput): Promise<Spool> {
    const id = randomUUID();
    const now = new Date().toISOString();

    // Less than a full spool means someone weighed it, or worked it out, just now.
    const weighedAt = input.remainingWeightG < input.netWeightG ? { weighedAt: now } : {};
    const spool: Spool = { ...input, ...weighedAt, id, workspaceId, addedBy, createdAt: now, updatedAt: now };

    // Keys last: nothing in the spool can override where the item is written.
    await this.table.put({
      Item: { ...spool, ...spoolKey(workspaceId, id), type: 'SPOOL' },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
    logger.info('Spool created', { workspaceId, spoolId: id });

    return spool;
  }

  /**
   * The fields a PATCH body changes, type-checked. `null` clears an optional
   * field; a required one can't be cleared, so there it is a type error. Any key that isn't an
   * updatable field -- including server-owned ones like id, workspaceId and
   * updatedAt -- is a 400, so a typo fails loudly instead of being a silent
   * no-op.
   */
  toSpoolUpdate(body: Record<string, unknown>): SpoolUpdate {
    const updates: SpoolUpdate = {};
    for (const key of Object.keys(body) as (keyof Spool)[]) {
      if (!ALLOWED_UPDATE_KEYS.includes(key)) {
        throw validationError(`Unrecognized field: ${key}`);
      }

      if (body[key] === null && !REQUIRED_KEYS.includes(key)) {
        (updates as Record<string, unknown>)[key] = null;
        continue;
      }
      assertFieldType(key, body[key]);
      (updates as Record<string, unknown>)[key] = body[key];
    }
    return updates;
  }

  /**
   * A PATCH body. `expectedRemainingWeightG` is what the person saw when they
   * set a new weight: a print may have been recorded since.
   */
  toSpoolChange({ expectedRemainingWeightG, ...body }: Record<string, unknown>): SpoolChange {
    if (expectedRemainingWeightG === undefined) return { updates: this.toSpoolUpdate(body) };
    if (!isStorableNumber(expectedRemainingWeightG)) throw validationError('expectedRemainingWeightG must be a number');
    return { updates: this.toSpoolUpdate(body), expectedRemainingWeightG };
  }

  /**
   * Null when the spool doesn't exist, and a 409 WEIGHT_CHANGED when it no
   * longer weighs `expectedRemainingWeightG`. With nothing to change, it's a plain
   * read. The write itself returns the previous values, so `previous` is right
   * even when two people save at once.
   */
  async updateSpool(
    workspaceId: string,
    spoolId: string,
    { updates, expectedRemainingWeightG }: SpoolChange,
  ): Promise<UpdatedSpool | null> {
    const requestedKeys = Object.keys(updates) as (keyof Spool)[];
    if (requestedKeys.length === 0) {
      const spool = await this.getSpool(workspaceId, spoolId);
      return spool && { spool, previous: spool };
    }

    // updatedAt is server-controlled -- always bumped on a real update,
    // regardless of what the caller asked to change.
    const now = new Date().toISOString();
    const values = {
      ...Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== null)),
      ...(updates.remainingWeightG === undefined ? {} : { weighedAt: now }),
      updatedAt: now,
    } as Partial<Spool>;
    const keys = Object.keys(values) as (keyof Spool)[];
    const cleared = requestedKeys.filter((key) => updates[key] === null);

    const set = `SET ${keys.map((_key, i) => `#k${i} = :v${i}`).join(', ')}`;
    const remove = cleared.length > 0 ? ` REMOVE ${cleared.map((_key, i) => `#r${i}`).join(', ')}` : '';

    try {
      const attributes = await this.table.update({
        Key: spoolKey(workspaceId, spoolId),
        UpdateExpression: set + remove,
        ExpressionAttributeNames: Object.fromEntries([
          ...keys.map((key, i) => [`#k${i}`, key]),
          ...cleared.map((key, i) => [`#r${i}`, key]),
        ]),
        ExpressionAttributeValues: {
          ...Object.fromEntries(keys.map((key, i) => [`:v${i}`, values[key]])),
          ...(expectedRemainingWeightG === undefined ? {} : { ':expected': expectedRemainingWeightG }),
        },
        ConditionExpression: expectedRemainingWeightG === undefined ? 'attribute_exists(PK)' : 'remainingWeightG = :expected',
        ReturnValues: 'ALL_OLD',
        ReturnValuesOnConditionCheckFailure: 'ALL_OLD',
      });
      logger.info('Spool updated', { workspaceId, spoolId, keys: requestedKeys });
      const previous = omitDynamoKeys<Spool>(attributes!);
      const spool: Spool = { ...previous, ...values };
      for (const key of cleared) delete spool[key];
      return { spool, previous };
    } catch (err) {
      if (!isConditionalCheckFailed(err)) throw err;
      // The refusal carries the item, if there is one.
      if (!(err as { Item?: unknown }).Item) return null;
      throw httpError(409, 'WEIGHT_CHANGED', "This spool's weight just changed. Check it and try again.");
    }
  }

  /**
   * A spool that is in a printer isn't deleted: unload it first
   * (printer-service), so no slot is left holding a spool that is gone.
   */
  async deleteSpool(workspaceId: string, spoolId: string): Promise<'deleted' | 'missing' | 'loaded'> {
    try {
      await this.table.delete({
        Key: spoolKey(workspaceId, spoolId),
        ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(loadedInPrinterId)',
        ReturnValuesOnConditionCheckFailure: 'ALL_OLD',
      });
      logger.info('Spool deleted', { workspaceId, spoolId });
      return 'deleted';
    } catch (err) {
      // The refusal carries the item, if there is one.
      if (isConditionalCheckFailed(err)) return (err as { Item?: unknown }).Item ? 'loaded' : 'missing';
      throw err;
    }
  }

  /**
   * Filters the workspace's spools. `lowStockThresholdG` is the workspace's
   * setting, which the caller reads from workspace-service; it is required
   * only when `filters.lowStockOnly` is set.
   */
  async searchSpools(workspaceId: string, filters: SpoolFilters, lowStockThresholdG?: number): Promise<SpoolSummary[]> {
    if (filters.lowStockOnly && lowStockThresholdG === undefined) {
      throw new Error('searchSpools: lowStockOnly needs the workspace low-stock threshold');
    }

    let spools = await this.querySpools(workspaceId, filters);

    if (filters.colorFamily) {
      spools = spools.filter((s) => colorFamily(s.colorHex) === filters.colorFamily);
    }
    if (filters.brand) {
      spools = spools.filter((s) => includesCI(s.brand, filters.brand!));
    }
    if (filters.nameContains) {
      spools = spools.filter((s) => includesCI(s.materialName, filters.nameContains!));
    }
    if (filters.storageLocation) {
      spools = spools.filter((s) => includesCI(s.storageLocation, filters.storageLocation!));
    }
    if (filters.diameterMm !== undefined) {
      spools = spools.filter((s) => Math.abs(s.filamentDiameterMm - filters.diameterMm!) <= DIAMETER_TOLERANCE_MM);
    }
    if (filters.lowStockOnly) {
      spools = spools.filter((s) => s.remainingWeightG < lowStockThresholdG!);
    }

    return spools.map(toSummary);
  }

  /** Totals across every spool; "low" means strictly below the threshold. */
  async summarizeSpools(workspaceId: string, lowStockThresholdG: number): Promise<InventorySummary> {
    const spools = await this.querySpools(workspaceId, {});

    const byMaterial: Record<string, number> = {};
    for (const spool of spools) {
      byMaterial[spool.materialType] = (byMaterial[spool.materialType] ?? 0) + 1;
    }

    return {
      spoolCount: spools.length,
      totalRemainingG: spools.reduce((sum, s) => sum + s.remainingWeightG, 0),
      brandCount: new Set(spools.map((s) => s.brand)).size,
      lowStockCount: spools.filter((s) => s.remainingWeightG < lowStockThresholdG).length,
      byMaterial,
    };
  }

  private async querySpools(workspaceId: string, filters: SpoolFilters): Promise<Spool[]> {
    const { values, ...pushdown } = pushdownFilter(filters);
    const items = await this.table.query({
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ...pushdown,
      ExpressionAttributeValues: { ':pk': `WORKSPACE#${workspaceId}`, ':skPrefix': 'SPOOL#', ...values },
    });
    return items.map((item) => omitDynamoKeys<Spool>(item));
  }
}

// Every method writes an entry and a finish line (layer "service", step "SpoolService.<method>").
traceMethods(SpoolService, logger, 'SpoolService');
