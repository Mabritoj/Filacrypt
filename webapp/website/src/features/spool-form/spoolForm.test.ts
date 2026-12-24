import { describe, expect, it } from 'vitest';
import { mockSpools } from '../../api/mock/spools';
import { mockUser } from '../../api/mock/user';
import type { Spool, UserPreferences } from '../../api/types';
import {
  toFormValues,
  toNewSpool,
  toSpoolUpdates,
  validateSpoolForm,
  type SpoolDraft,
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
  const context = { workspaceId: 'ws-1', addedBy: 'user-1', tag: undefined };

  it('keeps what the form never showed, and leaves out what is not known', () => {
    expect(
      toNewSpool(draft, { brand: 'Prusament', minNozzleTempC: null, netWeightG: 800 }, context),
    ).toEqual({
      brand: 'Prusament',
      materialType: 'PC',
      tags: ['contains_carbon_fiber'],
      netWeightG: 800,
      filamentDiameterMm: 1.75,
      serial: 'bf26593917',
      status: 'in_use',
      workspaceId: 'ws-1',
      addedBy: 'user-1',
    });
  });
});
