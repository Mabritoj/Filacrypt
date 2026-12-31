import { expect, it } from 'vitest';
import { mockSpools } from '../../api/mock/spools';
import type { Spool } from '../../api/types';
import { allocate } from './allocate';
import type { FilamentNeed } from './needs';
import { suggestSpools } from './suggest';

const spool = (id: string, colorHex: string | undefined, more: Partial<Spool> = {}): Spool => ({
  ...mockSpools[0],
  id,
  materialName: id,
  colorHex,
  remainingWeightG: 500,
  ...more,
});

const black = (grams: number, spoolIds: string[] = [], more: Partial<FilamentNeed> = {}) => ({
  key: 'black',
  colorHex: '#000000',
  materialType: 'PLA' as const,
  parts: [],
  prints: grams > 0 ? [{ name: 'lamp', grams }] : [],
  grams,
  uncounted: grams > 0 ? [] : ['lamp'],
  spoolIds,
  ...more,
});

/** The IDs it suggests for the first need. */
function suggest(needs: FilamentNeed[], spools: Spool[]) {
  const allocated = allocate(needs, spools);
  const { close, sameMaterial, others } = suggestSpools(allocated[0], allocated, spools);
  const ids = (list: Spool[]) => list.map(({ id }) => id);
  return { close: ids(close), sameMaterial: ids(sameMaterial), others: ids(others) };
}

const JET = '#17171a';
const GALAXY = '#26272f';

it('puts near blacks of the same material first, then the material, then the rest', () => {
  expect(
    suggest(
      [black(0)],
      [
        spool('white', '#ffffff'),
        spool('galaxy', GALAXY),
        spool('petg black', JET, { materialType: 'PETG' }),
        spool('jet', JET),
        spool('no color', undefined),
      ],
    ),
  ).toEqual({
    close: ['jet', 'galaxy'],
    sameMaterial: ['white', 'no color'],
    others: ['petg black'],
  });
});

it('leaves out spools that are empty, archived or chosen already', () => {
  expect(
    suggest(
      [black(600, ['chosen'])],
      [
        spool('chosen', JET),
        spool('empty', JET, { status: 'empty', remainingWeightG: 0 }),
        spool('archived', JET, { status: 'archived' }),
      ],
    ),
  ).toEqual({ close: [], sameMaterial: [], others: [] });
});

it('starts with the opened spool that is just enough, and else the fullest', () => {
  const jets = [
    spool('full', JET, { remainingWeightG: 1000 }),
    spool('enough', JET, { remainingWeightG: 300 }),
    spool('little', JET, { remainingWeightG: 90 }),
  ];
  expect(suggest([black(260)], jets).close).toEqual(['enough', 'full', 'little']);
  expect(suggest([black(2000)], jets).close).toEqual(['full', 'enough', 'little']);
});

it('goes for another spool of what was chosen, then what looks most like it', () => {
  expect(
    suggest(
      [black(900, ['galaxy'])],
      [
        spool('galaxy', GALAXY),
        spool('jet', JET),
        spool('almost galaxy', '#272830'),
        spool('galaxy again', GALAXY, { materialName: 'galaxy' }),
      ],
    ).close,
  ).toEqual(['galaxy again', 'almost galaxy', 'jet']);
});

it('counts what another filament of the project takes', () => {
  const other = black(480, ['shared'], { key: 'gray', colorHex: '#808080' });
  const spools = [spool('shared', JET), spool('free', JET, { remainingWeightG: 400 })];
  expect(suggest([black(100), other], spools).close).toEqual(['free', 'shared']);
});

it('takes any material when the file doesn’t name one, and has no close ones without a color', () => {
  const spools = [spool('jet', JET, { materialType: 'PETG' }), spool('white', '#ffffff')];
  expect(suggest([black(0, [], { materialType: undefined })], spools)).toEqual({
    close: ['jet'],
    sameMaterial: [],
    others: ['white'],
  });
  expect(suggest([black(0, [], { colorHex: undefined })], spools)).toEqual({
    close: [],
    sameMaterial: ['white'],
    others: ['jet'],
  });
});

it('looks for no color that the slicer filled in, until a spool says which one it is', () => {
  const spools = [spool('jet', JET), spool('galaxy', GALAXY), spool('white', '#ffffff')];
  const pink = { colorHex: '#db5182', isStarterColor: true };
  expect(suggest([black(600, [], { ...pink, colorHex: '#000000' })], spools).close).toEqual([]);
  expect(suggest([black(600, ['jet'], pink)], spools)).toMatchObject({
    close: ['galaxy'],
    sameMaterial: ['white'],
  });
});
