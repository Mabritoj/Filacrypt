import { describe, expect, it } from 'vitest';
import { mockModel, mockProject, mockSliced } from '../../api/mock/projects';
import type { ProjectFile } from '../../api/types';
import {
  bedNumber,
  copiesOf,
  filamentName,
  filamentNeeds,
  printUnits,
  unslicedBeds,
  withCopies,
} from './needs';

const needsOf = (...files: ProjectFile[]) => filamentNeeds({ ...mockProject, files });

describe('filamentNeeds', () => {
  it('puts the same color and material of every file together, one print for each copy to go', () => {
    const [black, orange] = filamentNeeds({
      ...mockProject,
      choices: [{ colorHex: '#000000', materialType: 'PLA', spoolIds: ['a', 'b'] }],
    });

    expect(black).toEqual({
      key: '#000000 PLA',
      colorHex: '#000000',
      materialType: 'PLA',
      parts: ['Base', 'Arm', 'clips.gcode'],
      prints: [
        { name: 'lamp_base.bgcode', grams: 260 },
        { name: 'clips.gcode', grams: 20 },
        { name: 'clips.gcode', grams: 20 },
      ],
      grams: 300,
      // Its other bed may have black too.
      uncounted: ['1 bed of lamp.3mf'],
      spoolIds: ['a', 'b'],
    });
    expect(orange).toMatchObject({
      prints: [],
      grams: 0,
      uncounted: ['1 bed of lamp.3mf'],
      spoolIds: [],
    });
  });

  it('keeps the same color in another material apart', () => {
    const petg = {
      ...mockSliced,
      filaments: [{ ...mockSliced.filaments[0], materialType: 'PETG' as const }],
    };
    expect(needsOf(mockSliced, petg).map(filamentName)).toEqual(['Black PLA', 'Black PETG']);
  });

  it('keeps a color the slicer filled in apart from the same one that was chosen', () => {
    const [filament] = mockSliced.filaments;
    const starter = { ...mockSliced, filaments: [{ ...filament, isStarterColor: true }] };
    const needs = needsOf(mockSliced, starter);
    expect(needs.map(({ isStarterColor }) => isStarterColor)).toEqual([undefined, true]);
  });

  it('leaves out a filament that no bed uses once all are sliced', () => {
    expect(needsOf({ ...mockModel, bedCount: 1 }).map(filamentName)).toEqual(['Black PLA']);
  });

  it('doesn’t know the grams of a color change, which the file gives together', () => {
    const [black, white] = needsOf({
      ...mockSliced,
      filaments: [
        { index: 1, colorHex: '#000000', materialType: 'PLA', parts: [] },
        { index: 1, colorHex: '#ffffff', materialType: 'PLA', parts: [] },
      ],
    });
    for (const need of [black, white]) {
      expect(need).toMatchObject({ prints: [], uncounted: ['clips.gcode'] });
    }
  });

  it('asks for nothing that is printed', () => {
    const printed = { ...mockSliced, beds: [{ ...mockSliced.beds[0], printed: 3 }] };
    expect(needsOf(printed)).toMatchObject([{ prints: [], grams: 0, uncounted: [] }]);
  });
});

it('lists what a file is printed as', () => {
  const all = { numbers: [], copies: 1, printed: 0 };
  expect(printUnits(mockModel)).toEqual([
    { ...all, bed: 0, name: 'lamp_base.bgcode' },
    { ...all, name: '1 bed of lamp.3mf' },
  ]);
  expect(printUnits({ ...mockModel, beds: [] })).toEqual([
    { ...all, name: 'lamp.3mf', numbers: [1, 2] },
  ]);
  expect(printUnits({ ...mockModel, bedCount: 1 })).toHaveLength(1);
});

it('names a filament by what is known of it', () => {
  expect(filamentName({ colorHex: '#e8621d' })).toBe('Orange filament');
  expect(filamentName({ materialType: 'PLA' })).toBe('PLA');
  expect(filamentName({})).toBe('Any filament');
});

describe('the beds of a model', () => {
  const [black, orange] = mockModel.filaments;
  const read: ProjectFile = {
    ...mockModel,
    filaments: [
      { ...black, onBeds: [1] },
      { ...orange, onBeds: [2] },
    ],
  };
  const bed = (name: string, ...indexes: number[]) => ({
    name,
    grams: indexes.map((index) => ({ index, grams: 10 })),
    printed: 0,
  });

  it('are told apart by the name PrusaSlicer gives a sliced file', () => {
    expect(bedNumber(mockModel, bed('lamp_0.2mm_bed2.bgcode', 1))).toBe(2);
    expect(bedNumber(mockModel, bed('lamp_bed7.bgcode', 1))).toBeUndefined();
  });

  it('or else by what they use, if only one of them uses that', () => {
    expect(bedNumber(read, bed('shade.bgcode', 2))).toBe(2);
    expect(bedNumber(read, bed('both.bgcode', 1, 2))).toBeUndefined();
    const alike = { ...read, filaments: [{ ...black, onBeds: [1, 2] }] };
    expect(bedNumber(alike, bed('base.bgcode', 1))).toBeUndefined();
    expect(unslicedBeds({ ...alike, beds: [bed('base.bgcode', 1)] })).toBeUndefined();
    // Not read from the model.
    expect(bedNumber(mockModel, bed('shade.bgcode', 2))).toBeUndefined();
  });

  it('leave a filament out of what isn’t counted when the bed that’s left doesn’t use it', () => {
    expect(unslicedBeds(read)).toEqual([2]);
    const [blackNeed, orangeNeed] = needsOf(read);
    expect(blackNeed.uncounted).toEqual([]);
    expect(orangeNeed.uncounted).toEqual(['1 bed of lamp.3mf']);
  });
});

describe('how often each bed is printed', () => {
  const [black, orange] = mockModel.filaments;
  const file: ProjectFile = {
    ...mockModel,
    bedCount: 3,
    filaments: [
      { ...black, onBeds: [1, 2, 3] },
      { ...orange, onBeds: [3] },
    ],
    beds: [{ name: 'lamp_bed1.bgcode', grams: [{ index: 1, grams: 10 }], printed: 2 }],
    copies: 2,
  };

  it('is the same until one is set', () => {
    expect(copiesOf(file, [3])).toBe(2);
    const changed = { ...file, ...withCopies(file, [3], 5) };
    expect(changed).toMatchObject({ copies: 2, bedCopies: [2, 2, 5] });
    expect([1, 2, 3].map((bed) => copiesOf(changed, [bed]))).toEqual([2, 2, 5]);
    expect(withCopies({ ...file, bedCount: 1 }, [1], 4)).toEqual({ copies: 4 });
  });

  it('is set for the others together when it isn’t known which they are', () => {
    expect(withCopies({ ...file, bedCopies: [4, 1, 1] }, [], 3)).toEqual({
      copies: 3,
      bedCopies: [4, 3, 3],
    });
  });

  it('decides what is still to print', () => {
    const [blackNeed, orangeNeed] = needsOf({ ...file, bedCopies: [5, 1, 1], printed: 1 });
    expect(blackNeed).toMatchObject({ grams: 30, uncounted: [] });
    expect(orangeNeed.uncounted).toEqual([]);
    const more = needsOf({ ...file, bedCopies: [1, 1, 2], printed: 1 });
    expect(more).toMatchObject([
      { grams: 0, uncounted: ['2 beds of lamp.3mf'] },
      { uncounted: ['2 beds of lamp.3mf'] },
    ]);
  });
});
