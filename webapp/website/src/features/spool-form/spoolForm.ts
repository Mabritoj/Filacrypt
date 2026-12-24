import type { NewSpool, SpoolUpdates } from '../../api/spools';
import type { MaterialTag, Spool, SpoolStatus, UserPreferences } from '../../api/types';
import { withFinish } from './finish';

/** The facts a form can ask for. The finish is the spool's first tag. */
export type SpoolField =
  | 'brand'
  | 'materialName'
  | 'materialType'
  | 'finish'
  | 'colorHex'
  | 'filamentDiameterMm'
  | 'minNozzleTempC'
  | 'maxNozzleTempC'
  | 'minBedTempC'
  | 'idealChamberTempC'
  | 'maxVolumetricFlowMm3s'
  | 'partCoolingFanPct'
  | 'status'
  | 'storageLocation'
  | 'openedAt'
  | 'purchasePriceCents'
  | 'vendor'
  | 'purchasedAt'
  | 'dryingTempC'
  | 'dryingTimeMin'
  | 'netWeightG'
  | 'remainingWeightG'
  | 'emptyContainerWeightG'
  | 'totalLengthMm'
  | 'densityGCm3'
  | 'batchLot'
  | 'serial'
  | 'manufacturedAt'
  | 'materialUuid';

/** A spool that may still be missing facts: one being added, or a whole one. */
export type SpoolDraft = Partial<Spool> &
  Pick<Spool, 'materialType' | 'tags' | 'netWeightG' | 'filamentDiameterMm'>;

/** What's in each input, as typed: in the units people use, not the ones stored. */
export type SpoolFormValues = Record<SpoolField, string>;
export type SpoolFormErrors = Partial<Record<SpoolField, string>>;

export const SPOOL_STATUS_LABELS: Record<SpoolStatus, string> = {
  in_use: 'In use',
  stored: 'Stored',
  empty: 'Empty',
  archived: 'Archived',
};

/** Shown next to a number, with how to get there from the stored value and back. */
interface Unit {
  label: string;
  show: (stored: number) => number;
  store: (shown: number) => number;
}

type NumberField = Extract<
  SpoolField,
  | 'filamentDiameterMm'
  | `${string}TempC`
  | 'maxVolumetricFlowMm3s'
  | 'partCoolingFanPct'
  | 'purchasePriceCents'
  | 'dryingTimeMin'
  | 'netWeightG'
  | 'remainingWeightG'
  | 'emptyContainerWeightG'
  | 'totalLengthMm'
  | 'densityGCm3'
>;
type DateField = 'openedAt' | 'purchasedAt' | 'manufacturedAt';

const DATE_FIELDS: readonly SpoolField[] = ['openedAt', 'purchasedAt', 'manufacturedAt'];

/** Every spool has these, so they can change but not be emptied. */
const REQUIRED_FIELDS: readonly SpoolField[] = [
  'brand',
  'materialName',
  'filamentDiameterMm',
  'netWeightG',
  'remainingWeightG',
];

const FEET_PER_METER = 3.28084;
/** Two decimals at most, without trailing zeros. */
const round = (value: number) => Math.round(value * 100) / 100;

const plain = (label: string): Unit => ({ label, show: (n) => n, store: (n) => n });
const scaled = (label: string, factor: number): Unit => ({
  label,
  show: (n) => n * factor,
  store: (n) => Math.round(n / factor),
});

export function numberUnits(preferences: UserPreferences): Record<NumberField, Unit> {
  const temperature: Unit =
    preferences.temperatureUnit === 'F'
      ? { label: '°F', show: (c) => (c * 9) / 5 + 32, store: (f) => round(((f - 32) * 5) / 9) }
      : plain('°C');
  return {
    filamentDiameterMm: plain('mm'),
    minNozzleTempC: temperature,
    maxNozzleTempC: temperature,
    minBedTempC: temperature,
    idealChamberTempC: temperature,
    dryingTempC: temperature,
    maxVolumetricFlowMm3s: plain('mm³/s'),
    partCoolingFanPct: plain('%'),
    purchasePriceCents: scaled(preferences.currency, 1 / 100),
    dryingTimeMin: scaled('hours', 1 / 60),
    netWeightG: plain('g'),
    remainingWeightG: plain('g'),
    emptyContainerWeightG: plain('g'),
    totalLengthMm:
      preferences.lengthUnit === 'ft' ? scaled('ft', FEET_PER_METER / 1000) : scaled('m', 1 / 1000),
    densityGCm3: plain('g/cm³'),
  };
}

export function toFormValues(spool: SpoolDraft, preferences: UserPreferences): SpoolFormValues {
  const text = (value: string | undefined) => value ?? '';
  const date = (iso: string | undefined) => iso?.slice(0, 10) ?? '';
  const numbers = Object.fromEntries(
    Object.entries(numberUnits(preferences)).map(([field, unit]) => {
      const stored = spool[field as NumberField];
      return [field, stored === undefined ? '' : String(round(unit.show(stored)))];
    }),
  ) as Record<NumberField, string>;

  return {
    ...numbers,
    brand: text(spool.brand),
    materialName: text(spool.materialName),
    materialType: spool.materialType,
    finish: spool.tags[0] ?? '',
    colorHex: text(spool.colorHex),
    status: text(spool.status),
    storageLocation: text(spool.storageLocation),
    openedAt: date(spool.openedAt),
    vendor: text(spool.vendor),
    purchasedAt: date(spool.purchasedAt),
    batchLot: text(spool.batchLot),
    serial: text(spool.serial),
    manufacturedAt: date(spool.manufacturedAt),
    materialUuid: text(spool.materialUuid),
  };
}

/** What's wrong with the values, by field. Empty when they can be saved. */
export function validateSpoolForm(
  values: SpoolFormValues,
  preferences: UserPreferences,
): SpoolFormErrors {
  const errors: SpoolFormErrors = {};
  const number = (field: NumberField) =>
    values[field].trim() === '' ? undefined : Number(values[field]);

  for (const field of Object.keys(numberUnits(preferences)) as NumberField[]) {
    const value = number(field);
    if (value === undefined) continue;
    if (Number.isNaN(value)) errors[field] = 'Enter a number.';
    else if (value < 0 && !field.endsWith('TempC')) errors[field] = "Can't be below zero.";
  }
  for (const field of REQUIRED_FIELDS) {
    if (values[field].trim() === '') errors[field] = 'Every spool needs this.';
  }
  if (values.colorHex !== '' && !/^#[0-9a-f]{6}$/i.test(values.colorHex)) {
    errors.colorHex = 'Use a code like #cf9161.';
  }

  const [full, left] = [number('netWeightG'), number('remainingWeightG')];
  if (!errors.netWeightG && full !== undefined && left !== undefined && full < left) {
    errors.netWeightG = `There are still ${Math.round(left)} g left on it.`;
  }
  const [from, to] = [number('minNozzleTempC'), number('maxNozzleTempC')];
  if (from !== undefined && to !== undefined && from > to) {
    errors.maxNozzleTempC = 'Lower than nozzle from.';
  }
  return errors;
}

/**
 * Only the fields that were changed, ready to save. Comparing what was typed,
 * not the stored numbers, keeps a rounded unit (feet, °F) from counting as an
 * edit. An emptied field is `null`, which clears it.
 */
export function toSpoolUpdates(
  initial: SpoolFormValues,
  values: SpoolFormValues,
  spool: SpoolDraft,
  preferences: UserPreferences,
): SpoolUpdates {
  const units = numberUnits(preferences);
  const updates: Record<string, unknown> = {};

  for (const field of Object.keys(values) as SpoolField[]) {
    const value = values[field].trim();
    if (value === initial[field]) continue;
    if (field === 'finish') {
      updates.tags = withFinish(spool.tags, value as MaterialTag | '');
    } else if (value === '') {
      updates[field] = null;
    } else if (field in units) {
      updates[field] = units[field as NumberField].store(Number(value));
    } else if (isDateField(field)) {
      updates[field] = new Date(value).toISOString();
    } else {
      updates[field] = value;
    }
  }
  return updates as SpoolUpdates;
}

/** The spool to add: what was known about it, with what the form changed on top. */
export function toNewSpool(
  draft: SpoolDraft,
  updates: SpoolUpdates,
  { workspaceId, addedBy, tag }: Pick<NewSpool, 'workspaceId' | 'addedBy' | 'tag'>,
): NewSpool {
  const facts = { status: 'in_use', ...draft, ...updates, workspaceId, addedBy, tag };
  // On a new spool, a fact that was emptied is one that isn't known.
  const known = Object.entries(facts).filter(([, value]) => value !== null && value !== undefined);
  // The form insists on everything a spool can't do without.
  return Object.fromEntries(known) as unknown as NewSpool;
}

export function isNumberField(field: SpoolField, units: object): field is NumberField {
  return field in units;
}

export function isDateField(field: SpoolField): field is DateField {
  return DATE_FIELDS.includes(field);
}
