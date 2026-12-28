import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { mockSpools } from '../../api/mock/spools';
import { mockUser } from '../../api/mock/user';
import type { Spool, UserPreferences } from '../../api/types';
import {
  toFormValues,
  toNewSpool,
  splitSpoolError,
  toSpoolUpdates,
  validateSpoolForm,
  type SpoolDraft,
  type SpoolField,
  type SpoolFormValues,
} from './spoolForm';

const spool: Spool = mockSpools[0];
const metric: UserPreferences = {
  ...mockUser.preferences,
  temperatureUnit: 'C',
  lengthUnit: 'm',
  currency: 'USD',
};
const imperial: UserPreferences = { ...metric, temperatureUnit: 'F', lengthUnit: 'ft' };

function updatesFor(edits: Partial<SpoolFormValues>, preferences = metric, from = spool) {
  const initial = toFormValues(from, preferences);
  return toSpoolUpdates(initial, { ...initial, ...edits }, from, preferences);
}
const errorsFor = (edits: Partial<SpoolFormValues>) =>
  validateSpoolForm({ ...toFormValues(spool, metric), ...edits }, metric);

describe('toFormValues', () => {
  it('shows money, length and time in the units people use', () => {
    expect(toFormValues(spool, metric)).toMatchObject({
      purchasePriceCents: '29.99',
      totalLengthMm: '331',
      dryingTimeMin: '6',
      minNozzleTempC: '205',
      openedAt: '2025-11-20',
      finish: 'glitter',
    });
  });

  it('follows the unit preferences, and leaves unknowns blank', () => {
    const values = toFormValues({ ...spool, vendor: undefined }, imperial);
    expect(values).toMatchObject({ minNozzleTempC: '401', totalLengthMm: '1085.96', vendor: '' });
  });
});

describe('toSpoolUpdates', () => {
  it.each([metric, imperial])('changes nothing when nothing was typed', (preferences) => {
    expect(updatesFor({}, preferences)).toEqual({});
  });

  it('converts back to what is stored', () => {
    expect(
      updatesFor({
        purchasePriceCents: '19.99',
        totalLengthMm: '330.5',
        dryingTimeMin: '1.5',
        openedAt: '2026-12-01',
      }),
    ).toEqual({
      purchasePriceCents: 1999,
      totalLengthMm: 330500,
      dryingTimeMin: 90,
      openedAt: '2026-12-01T00:00:00.000Z',
    });
    expect(updatesFor({ minNozzleTempC: '392' }, imperial)).toEqual({ minNozzleTempC: 200 });
  });

  it('clears an emptied field with null', () => {
    expect(updatesFor({ vendor: ' ', dryingTempC: '' })).toEqual({
      vendor: null,
      dryingTempC: null,
    });
  });

  it("changes the finish without losing the spool's other tags", () => {
    const tagged: Spool = { ...spool, tags: ['glitter', 'recycled'] };
    expect(updatesFor({ finish: 'matte' }, metric, tagged)).toEqual({
      tags: ['matte', 'recycled'],
    });
    expect(updatesFor({ finish: 'recycled' }, metric, tagged)).toEqual({ tags: ['recycled'] });
    expect(updatesFor({ finish: '' }, metric, tagged)).toEqual({ tags: ['recycled'] });
  });
});

describe('validateSpoolForm', () => {
  it('accepts a spool as it is, and one with only the required facts', () => {
    expect(errorsFor({})).toEqual({});
    expect(errorsFor({ vendor: '', colorHex: '', minNozzleTempC: '', serial: '' })).toEqual({});
  });

  it.each([
    ['brand', { brand: ' ' }],
    ['filamentDiameterMm', { filamentDiameterMm: '' }],
    ['purchasePriceCents', { purchasePriceCents: '-1' }],
    ['colorHex', { colorHex: '#12' }],
    ['netWeightG', { netWeightG: '500' }],
    ['maxNozzleTempC', { minNozzleTempC: '230', maxNozzleTempC: '220' }],
  ])('points at %s', (field, edits) => {
    expect(Object.keys(errorsFor(edits))).toEqual([field]);
  });
});

describe('validateSpoolForm, going by the limits of the API', () => {
  const day = (offset: number) =>
    new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const message = (field: SpoolField, value: string, preferences = metric) =>
    validateSpoolForm({ ...toFormValues(spool, preferences), [field]: value }, preferences)[field];

  it.each<[SpoolField, string, string, string]>([
    ['netWeightG', '25000', '25001', 'Can be at most 25,000 g.'],
    ['netWeightG', '1000', '0', 'Must be above zero.'],
    ['filamentDiameterMm', '5', '5.1', 'Can be at most 5 mm.'],
    ['densityGCm3', '20', '0', 'Must be above zero.'],
    ['emptyContainerWeightG', '0', '5001', 'Can be at most 5,000 g.'],
    ['maxNozzleTempC', '500', '501', 'Can be at most 500 °C.'],
    ['minNozzleTempC', '-50', '-51', 'Must be at least -50 °C.'],
    ['minBedTempC', '250', '251', 'Can be at most 250 °C.'],
    ['purchasePriceCents', '100000', '100000.01', 'Can be at most 100,000 USD.'],
    ['totalLengthMm', '15000', '15001', 'Can be at most 15,000 m.'],
    ['dryingTimeMin', '168', '169', 'Can be at most 168 hours.'],
    ['partCoolingFanPct', '100', '1e999', 'Can be at most 100 %.'],
    ['brand', 'x'.repeat(80), 'x'.repeat(81), 'Can be at most 80 characters.'],
    ['materialUuid', 'x'.repeat(64), 'x'.repeat(65), 'Can be at most 64 characters.'],
    ['openedAt', '2000-01-01', '1999-12-31', 'Must be between the year 2000 and a year from now.'],
    ['purchasedAt', day(366), day(367), 'Must be between the year 2000 and a year from now.'],
    ['purchasedAt', day(0), '20250-01-01', 'Must be between the year 2000 and a year from now.'],
  ])('%s: %s is fine, %s is not', (field, good, bad, problem) => {
    expect(message(field, good)).toBeUndefined();
    expect(message(field, bad)).toBe(problem);
  });

  it('says a limit in the unit that is on the form', () => {
    expect(message('maxNozzleTempC', '932', imperial)).toBeUndefined();
    expect(message('maxNozzleTempC', '933', imperial)).toBe('Can be at most 932 °F.');
    expect(message('totalLengthMm', '49213', imperial)).toBe('Can be at most 49,212.6 ft.');
  });

  it('lets a saved spool keep an old value past a limit, but not change it to another', () => {
    const saved = toFormValues({ ...spool, netWeightG: 500, dryingTempC: 300 }, metric);
    const errors = (edits: Partial<SpoolFormValues>) =>
      validateSpoolForm({ ...saved, ...edits }, metric, saved);
    expect(errors({ vendor: 'Printed Solid' })).toEqual({});
    expect(Object.keys(errors({ dryingTempC: '301', netWeightG: '600' })).sort()).toEqual([
      'dryingTempC',
      'netWeightG',
    ]);
  });
});

describe('splitSpoolError', () => {
  const refused = new ApiError('tags.0 is odd; vendor is long; x is unknown', 400, undefined, [
    { field: 'tags.0', message: "isn't in the right format" },
    { field: 'vendor', message: 'can be at most 80 characters' },
  ]);

  it('puts what is wrong with a tag beside the finish', () => {
    expect(splitSpoolError(refused, ['finish', 'vendor'])).toEqual({
      errors: { finish: "Isn't in the right format.", vendor: 'Can be at most 80 characters.' },
      message: undefined,
    });
  });

  it('has a message for what no field on the form is about', () => {
    expect(splitSpoolError(refused, ['finish'])).toEqual({
      errors: { finish: "Isn't in the right format." },
      message: refused.message,
    });
  });
});

describe('toNewSpool', () => {
  const draft: SpoolDraft = {
    materialType: 'PC',
    tags: ['contains_carbon_fiber'],
    netWeightG: 868,
    filamentDiameterMm: 1.75,
    minNozzleTempC: 275,
    maxNozzleTempC: undefined,
    serial: 'bf26593917',
  };

  it('keeps what the form never showed, and leaves out what is not known', () => {
    expect(
      toNewSpool(draft, { brand: 'Prusament', minNozzleTempC: null, netWeightG: 800 }),
    ).toEqual({
      brand: 'Prusament',
      materialType: 'PC',
      tags: ['contains_carbon_fiber'],
      netWeightG: 800,
      filamentDiameterMm: 1.75,
      serial: 'bf26593917',
      status: 'in_use',
    });
  });
});
