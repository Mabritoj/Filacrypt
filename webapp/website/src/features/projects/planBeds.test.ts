import { describe, expect, it } from 'vitest';
import { mockModel, mockProject, mockSliced } from '../../api/mock/projects';
import { mockSpools } from '../../api/mock/spools';
import type { ProjectFile, Spool, SpoolsForFilament } from '../../api/types';
import { planBeds } from './planBeds';
import { readNeeds } from './projectText';

const [black, orange] = mockModel.filaments;
const model: ProjectFile = {
  ...mockModel,
  filaments: [
    { ...black, onBeds: [1, 2] },
    { ...orange, onBeds: [2] },
  ],
  beds: [],
};
const sliced = (name: string, grams: Record<number, number>, printed = 0) => ({
  name,
  grams: Object.entries(grams).map(([index, amount]) => ({ index: Number(index), grams: amount })),
  printed,
});
const spool = (id: string, remainingWeightG: number): Spool => ({
  ...mockSpools[0],
  id,
  remainingWeightG,
});
const forBlack = (...spoolIds: string[]): SpoolsForFilament[] => [
  { colorHex: '#000000', materialType: 'PLA', spoolIds },
];

/** Each bed in short: its title, and its filaments with their grams and spools. */
function plan(files: ProjectFile[], choices: SpoolsForFilament[] = [], spools: Spool[] = []) {
  return planBeds(files, readNeeds({ ...mockProject, files, choices }, spools)).map(
    ({ title, filaments }) => [
      title,
      ...filaments.map(({ need, grams, spools: own, isShort }) =>
        [need.materialType, grams, own.map(({ id }) => id).join('+'), isShort && 'short']
          .filter(Boolean)
          .join(' '),
      ),
    ],
  );
}

describe('planBeds', () => {
  it('shows what each bed of a model needs', () => {
    expect(plan([model, mockSliced], forBlack('x'), [spool('x', 500)])).toEqual([
      ['Bed 1', 'PLA x'],
      ['Bed 2', 'PLA x', 'PETG'],
      ['clips.gcode', 'PLA 20 x'],
    ]);
  });

  it('puts sliced beds in their place, with their grams and the spool that is for them', () => {
    const file = { ...model, beds: [sliced('lamp_bed2.bgcode', { 1: 100, 2: 30 })] };
    expect(plan([file])).toEqual([
      ['Bed 1', 'PLA'],
      ['Bed 2', 'PLA 100', 'PETG 30'],
    ]);

    const both = { ...file, beds: [...file.beds, sliced('lamp_bed1.bgcode', { 1: 200 })] };
    expect(plan([both], forBlack('x', 'y'), [spool('x', 210), spool('y', 50)])).toEqual([
      ['Bed 1', 'PLA 200 x'],
      // What's left in both together isn't 100 g.
      ['Bed 2', 'PLA 100 x+y short', 'PETG 30'],
    ]);
  });

  it("says so when it isn't known which bed needs what", () => {
    const [rest] = planBeds(
      [mockModel],
      readNeeds({ ...mockProject, files: [mockModel] }, []),
    ).slice(-1);
    expect(rest).toMatchObject({ title: '1 more bed', isMixed: true, isUnread: true });
    expect(rest.filaments).toHaveLength(2);
    expect(plan([{ ...mockModel, beds: [] }])).toEqual([['2 beds', 'PLA', 'PETG']]);
  });

  it('keeps the colors of a color change on their own bed, without grams for each', () => {
    const changed = { ...orange, index: 1, onBeds: [2] };
    const file = {
      ...model,
      filaments: [model.filaments[0], changed],
      beds: [sliced('lamp_bed1.bgcode', { 1: 50 }), sliced('lamp_bed2.bgcode', { 1: 60 })],
    };
    expect(plan([file])).toEqual([
      ['Bed 1', 'PLA 50'],
      ['Bed 2', 'PLA', 'PETG'],
    ]);
  });
});
