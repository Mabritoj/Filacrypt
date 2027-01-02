import { randomUUID } from 'crypto';
import { getMainTable, isConditionalCheckFailed, type Table } from 'data-layer';
import { httpError } from 'domain-errors';
import { omitDynamoKeys } from 'dynamo-utils';
import { amount, color, currency, invalidInput, LIMITS, materialType, moment, positiveAmount, temperature, text, z } from 'input-validation';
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

/** Tags and certifications are codes such as `matte` or `ul_94_v0`. New ones are fine. */
const codes = (max: number) => z.array(z.string().max(LIMITS.code).regex(/^[a-z0-9_]+$/)).max(max);

/** Every spool has these, so an edit can change them but not clear them. */
const requiredFields = {
  brand: text(LIMITS.name),
  materialType: materialType(),
  materialName: text(LIMITS.materialName),
  tags: codes(LIMITS.tags),
  netWeightG: positiveAmount(LIMITS.weightG),
  remainingWeightG: amount(LIMITS.weightG),
  filamentDiameterMm: positiveAmount(LIMITS.diameterMm),
  status: z.enum(SPOOL_STATUSES),
};
const optionalFields = {
  certifications: codes(LIMITS.certifications),
  colorHex: color(),
  actualNetWeightG: positiveAmount(LIMITS.weightG),
  emptyContainerWeightG: amount(LIMITS.emptySpoolG),
  densityGCm3: positiveAmount(LIMITS.densityGCm3),
  totalLengthMm: amount(LIMITS.lengthMm),
  minNozzleTempC: temperature(LIMITS.nozzleTempC),
  maxNozzleTempC: temperature(LIMITS.nozzleTempC),
  preheatTempC: temperature(LIMITS.nozzleTempC),
  minBedTempC: temperature(LIMITS.bedTempC),
  maxBedTempC: temperature(LIMITS.bedTempC),
  minChamberTempC: temperature(LIMITS.bedTempC),
  maxChamberTempC: temperature(LIMITS.bedTempC),
  idealChamberTempC: temperature(LIMITS.bedTempC),
  maxVolumetricFlowMm3s: amount(LIMITS.flowMm3s),
  partCoolingFanPct: amount(LIMITS.fanPct),
  dryingTempC: temperature(LIMITS.bedTempC),
  dryingTimeMin: amount(LIMITS.dryingTimeMin),
  purchasePriceCents: z.int().min(0).max(LIMITS.priceCents),
  purchaseCurrency: currency(),
  purchasedAt: moment(),
  vendor: text(LIMITS.name),
  storageLocation: text(LIMITS.name),
  openedAt: moment(),
  brandUuid: text(LIMITS.code),
  materialUuid: text(LIMITS.code),
  packageUuid: text(LIMITS.code),
  instanceUuid: text(LIMITS.code),
  gtin: text(LIMITS.code),
  batchLot: text(LIMITS.code),
  serial: text(LIMITS.code),
  manufacturedAt: moment(),
  countryOfOrigin: text(LIMITS.name),
};

const tagSchema = z.strictObject({
  /** Blank when the phone couldn't tell. */
  uid: z.string().max(LIMITS.code),
  standard: text(LIMITS.name),
  writeProtection: z.enum(['no', 'irreversible', 'protect_page_unlockable']),
  healthy: z.boolean(),
  lastScannedAt: moment().optional(),
  lastWrittenAt: moment().optional(),
  memoryUsedBytes: z.int().min(0).optional(),
  memoryTotalBytes: z.int().min(0).optional(),
});

/**
 * Two values where one can't be above the other. The schemas compare them when
 * a request sends both, and the database when it sends one.
 */
const PAIRS = [
  { low: 'remainingWeightG', high: 'netWeightG', lowError: "can't be more than the full weight", highError: "can't be less than what is left on it" },
  { low: 'minNozzleTempC', high: 'maxNozzleTempC', lowError: "can't be above the maximum", highError: "can't be below the minimum" },
] as const;

type PairValues = { [Key in (typeof PAIRS)[number]['low' | 'high']]?: unknown };
const isOutOfOrder = (values: PairValues, { low, high }: (typeof PAIRS)[number]): boolean => {
  const [from, to] = [values[low], values[high]];
  return typeof from === 'number' && typeof to === 'number' && from > to;
};

/** Adds the pair rules to a schema. They run whatever else is wrong, so one answer names it all. */
function withPairs<Schema extends z.ZodType<PairValues>>(schema: Schema): Schema {
  return PAIRS.reduce<Schema>(
    (checked, pair) =>
      checked.refine((values) => !isOutOfOrder(values, pair), { path: [pair.high], error: pair.highError, when: ({ value }) => typeof value === 'object' && value !== null }),
    schema,
  );
}

/** What adding a spool takes. The server sets everything else about it. */
export const newSpoolSchema = withPairs(
  z.strictObject({ ...requiredFields, ...z.strictObject(optionalFields).partial().shape, tag: tagSchema.optional() }),
);

/** An optional field can be left alone, or cleared with `null`. */
type Clearable<Shape> = { [Key in keyof Shape]: Shape[Key] extends z.ZodType ? z.ZodOptional<z.ZodNullable<Shape[Key]>> : never };
const clearable = Object.fromEntries(
  Object.entries(optionalFields).map(([field, schema]) => [field, schema.nullable().optional()]),
) as unknown as Clearable<typeof optionalFields>;

/**
 * What changing a spool takes: any of its fields, but not the tag, which is
 * only set when it is added. `expectedRemainingWeightG` is what the person saw
 * when they set a new weight: a print may have been recorded since.
 */
export const spoolChangeSchema = withPairs(
  z.strictObject({
    ...z.strictObject(requiredFields).partial().shape,
    ...clearable,
    /** Compared with what is saved, which may be from before the limits. */
    expectedRemainingWeightG: z.number().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).optional(),
  }),
).transform(({ expectedRemainingWeightG, ...updates }) => ({ updates, expectedRemainingWeightG }));

export type SpoolInput = z.output<typeof newSpoolSchema>;
/** The changed fields. `null` clears an optional one. */
export type SpoolUpdate = z.output<typeof spoolChangeSchema>['updates'];

/** An edit, and what the spool must still weigh for it to go through. */
export interface SpoolChange {
  updates: SpoolUpdate;
  expectedRemainingWeightG?: number;
}

/** A saved update, with the spool as it was just before. */
export interface UpdatedSpool {
  spool: Spool;
  previous: Spool;
}

const spoolKey = (workspaceId: string, spoolId: string) => ({ PK: `WORKSPACE#${workspaceId}`, SK: `SPOOL#${spoolId}` });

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
  loadedInPrinterId?: string;
  loadedInSlot?: number;
  purchasePriceCents?: number;
  purchaseCurrency?: string;
  purchasedAt?: string;
  openedAt?: string;
  createdAt: string;
}

/** Totals across every spool in a workspace. */
export interface InventorySummary {
  spoolCount: number;
  totalRemainingG: number;
  brandCount: number;
  lowStockCount: number;
  byMaterial: Record<string, number>;
  remainingGByMaterial: Record<string, number>;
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
    loadedInPrinterId: spool.loadedInPrinterId,
    loadedInSlot: spool.loadedInSlot,
    purchasePriceCents: spool.purchasePriceCents,
    purchaseCurrency: spool.purchaseCurrency,
    purchasedAt: spool.purchasedAt,
    openedAt: spool.openedAt,
    createdAt: spool.createdAt,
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

  /** Which of these spools the workspace has. */
  async findExisting(workspaceId: string, spoolIds: string[]): Promise<Set<string>> {
    if (spoolIds.length === 0) return new Set();
    const items = await this.table.batchGet(
      spoolIds.map((id) => spoolKey(workspaceId, id)),
      { ProjectionExpression: 'id' },
    );
    return new Set(items.map(({ id }) => id as string));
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
   * Null when the spool doesn't exist, and a 409 WEIGHT_CHANGED when it no
   * longer weighs `expectedRemainingWeightG`. An edit that sends one of a pair
   * (PAIRS) is compared with the other as it is saved: a 400 when it doesn't
   * fit. With nothing to change, it's a plain read. The write itself returns the previous values, so `previous` is right
   * even when two people save at once.
   */
  async updateSpool(
    workspaceId: string,
    spoolId: string,
    { updates, expectedRemainingWeightG }: SpoolChange,
  ): Promise<UpdatedSpool | null> {
    const requestedKeys = Object.keys(updates) as (keyof SpoolUpdate)[];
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

    /** Holds unless the other one of the pair is saved and doesn't fit. */
    const fits = PAIRS.flatMap(({ low, high }) =>
      ([[low, high, '>='], [high, low, '<=']] as const).flatMap(([sent, saved, sign]) =>
        values[sent] === undefined || updates[saved] !== undefined
          ? []
          : [{ saved, condition: `(attribute_not_exists(#${saved}) OR #${saved} ${sign} :v${keys.indexOf(sent)})` }],
      ),
    );

    const set = `SET ${keys.map((_key, i) => `#k${i} = :v${i}`).join(', ')}`;
    const remove = cleared.length > 0 ? ` REMOVE ${cleared.map((_key, i) => `#r${i}`).join(', ')}` : '';

    try {
      const attributes = await this.table.update({
        Key: spoolKey(workspaceId, spoolId),
        UpdateExpression: set + remove,
        ExpressionAttributeNames: Object.fromEntries([
          ...keys.map((key, i) => [`#k${i}`, key]),
          ...cleared.map((key, i) => [`#r${i}`, key]),
          ...fits.map(({ saved }) => [`#${saved}`, saved]),
        ]),
        ExpressionAttributeValues: {
          ...Object.fromEntries(keys.map((key, i) => [`:v${i}`, values[key]])),
          ...(expectedRemainingWeightG === undefined ? {} : { ':expected': expectedRemainingWeightG }),
        },
        ConditionExpression: [
          expectedRemainingWeightG === undefined ? 'attribute_exists(PK)' : 'remainingWeightG = :expected',
          ...fits.map(({ condition }) => condition),
        ].join(' AND '),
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
      if (fits.length > 0) await this.assertPairsFit(workspaceId, spoolId, updates, expectedRemainingWeightG);
      throw httpError(409, 'WEIGHT_CHANGED', "This spool's weight just changed. Check it and try again.");
    }
  }

  /**
   * After a refused edit: a 400 when what it sent doesn't fit what is saved.
   * Not when the weight isn't what the person saw, because that comes first.
   */
  private async assertPairsFit(workspaceId: string, spoolId: string, updates: SpoolUpdate, expectedRemainingWeightG?: number): Promise<void> {
    const saved = await this.table.get({ Key: spoolKey(workspaceId, spoolId), ConsistentRead: true });
    if (!saved || (expectedRemainingWeightG !== undefined && saved.remainingWeightG !== expectedRemainingWeightG)) return;
    const problems = PAIRS.filter((pair) => isOutOfOrder({ ...saved, ...updates }, pair)).map(({ low, high, lowError, highError }) =>
      updates[high] === undefined ? { field: low, message: lowError } : { field: high, message: highError },
    );
    if (problems.length > 0) throw invalidInput(problems);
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
    const remainingGByMaterial: Record<string, number> = {};
    for (const spool of spools) {
      byMaterial[spool.materialType] = (byMaterial[spool.materialType] ?? 0) + 1;
      remainingGByMaterial[spool.materialType] = (remainingGByMaterial[spool.materialType] ?? 0) + spool.remainingWeightG;
    }

    return {
      spoolCount: spools.length,
      totalRemainingG: spools.reduce((sum, s) => sum + s.remainingWeightG, 0),
      brandCount: new Set(spools.map((s) => s.brand)).size,
      lowStockCount: spools.filter((s) => s.remainingWeightG < lowStockThresholdG).length,
      byMaterial,
      remainingGByMaterial,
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
