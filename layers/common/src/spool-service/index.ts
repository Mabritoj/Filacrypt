import { randomUUID } from 'crypto';
import { getMainTable, isConditionalCheckFailed, type Table } from 'data-layer';
import { httpError } from 'domain-errors';
import { omitDynamoKeys } from 'dynamo-utils';
import { createLogger } from 'logger';

const logger = createLogger('spool-service');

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
  status: 'in_use' | 'stored' | 'empty' | 'archived';
  loadedInPrinterId?: string;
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
export type SpoolInput = Omit<NewSpool, 'workspaceId' | 'addedBy'>;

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
  'loadedInPrinterId',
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

const spoolKey = (workspaceId: string, spoolId: string) => ({ PK: `WORKSPACE#${workspaceId}`, SK: `SPOOL#${spoolId}` });

const validationError = (message: string) => httpError(400, 'VALIDATION_ERROR', message);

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
   * Validates a create request body and keeps only known spool fields.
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

    return Object.fromEntries(CREATE_KEYS.filter((key) => key in body).map((key) => [key, body[key]])) as unknown as SpoolInput;
  }

  async createSpool(workspaceId: string, addedBy: string, input: SpoolInput, correlationId?: string): Promise<Spool> {
    const id = randomUUID();
    const now = new Date().toISOString();

    const spool: Spool = { ...input, id, workspaceId, addedBy, createdAt: now, updatedAt: now };

    // Keys last: nothing in the spool can override where the item is written.
    await this.table.put({
      Item: { ...spool, ...spoolKey(workspaceId, id), type: 'SPOOL' },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
    logger.info('Spool created', { workspaceId, spoolId: id, correlationId });

    return spool;
  }

  /**
   * The fields a PATCH body changes, type-checked. Any key that isn't an
   * updatable field -- including server-owned ones like id, workspaceId and
   * updatedAt -- is a 400, so a typo fails loudly instead of being a silent
   * no-op.
   */
  toSpoolUpdate(body: Record<string, unknown>): Partial<Spool> {
    const updates: Partial<Spool> = {};
    for (const key of Object.keys(body) as (keyof Spool)[]) {
      if (!ALLOWED_UPDATE_KEYS.includes(key)) {
        throw validationError(`Unrecognized field: ${key}`);
      }

      if (NUMBER_UPDATE_KEYS.includes(key) && typeof body[key] !== 'number') {
        throw validationError(`${key} must be a number`);
      }
      if (STRING_UPDATE_KEYS.includes(key) && typeof body[key] !== 'string') {
        throw validationError(`${key} must be a string`);
      }
      if (ARRAY_UPDATE_KEYS.includes(key) && !Array.isArray(body[key])) {
        throw validationError(`${key} must be an array`);
      }
      (updates as Record<string, unknown>)[key] = body[key];
    }
    return updates;
  }

  /** Null when the spool doesn't exist. With nothing to change, it's a plain read. */
  async updateSpool(
    workspaceId: string,
    spoolId: string,
    updates: Partial<Spool>,
    correlationId?: string,
  ): Promise<Spool | null> {
    const requestedKeys = Object.keys(updates) as (keyof Spool)[];
    if (requestedKeys.length === 0) {
      return this.getSpool(workspaceId, spoolId);
    }

    // updatedAt is server-controlled -- always bumped on a real update,
    // regardless of what the caller asked to change.
    const values: Partial<Spool> = { ...updates, updatedAt: new Date().toISOString() };
    const keys = Object.keys(values) as (keyof Spool)[];

    try {
      const attributes = await this.table.update({
        Key: spoolKey(workspaceId, spoolId),
        UpdateExpression: `SET ${keys.map((_key, i) => `#k${i} = :v${i}`).join(', ')}`,
        ExpressionAttributeNames: Object.fromEntries(keys.map((key, i) => [`#k${i}`, key])),
        ExpressionAttributeValues: Object.fromEntries(keys.map((key, i) => [`:v${i}`, values[key]])),
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      });
      logger.info('Spool updated', { workspaceId, spoolId, keys: requestedKeys, correlationId });
      return omitDynamoKeys<Spool>(attributes!);
    } catch (err) {
      if (isConditionalCheckFailed(err)) return null;
      throw err;
    }
  }

  /** False when the spool doesn't exist. */
  async deleteSpool(workspaceId: string, spoolId: string, correlationId?: string): Promise<boolean> {
    try {
      await this.table.delete({
        Key: spoolKey(workspaceId, spoolId),
        ConditionExpression: 'attribute_exists(PK)',
      });
      logger.info('Spool deleted', { workspaceId, spoolId, correlationId });
      return true;
    } catch (err) {
      if (isConditionalCheckFailed(err)) return false;
      throw err;
    }
  }
}
