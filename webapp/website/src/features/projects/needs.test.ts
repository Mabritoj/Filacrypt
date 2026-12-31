import { describe, expect, it } from 'vitest';
import { mockModel, mockProject, mockSliced } from '../../api/mock/projects';
import type { ProjectFile } from '../../api/types';
import { filamentName, filamentNeeds, printUnits } from './needs';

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
  expect(printUnits(mockModel)).toEqual([
    { bed: 0, name: 'lamp_base.bgcode', printed: 0 },
    { name: '1 bed of lamp.3mf', printed: 0 },
  ]);
  expect(printUnits({ ...mockModel, beds: [] })).toEqual([{ name: 'lamp.3mf', printed: 0 }]);
  expect(printUnits({ ...mockModel, bedCount: 1 })).toHaveLength(1);
});

it('names a filament by what is known of it', () => {
  expect(filamentName({ colorHex: '#e8621d' })).toBe('Orange filament');
  expect(filamentName({ materialType: 'PLA' })).toBe('PLA');
  expect(filamentName({})).toBe('Any filament');
});
