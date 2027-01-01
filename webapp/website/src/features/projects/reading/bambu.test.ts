import { bambuFile, bambuPart, bambuPlate, metadata } from '../../../test/printFiles';
import { matchParts } from './bambu';
import { readPrintFile } from './readPrintFile';

const BLACK = { index: 1, colorHex: '#26272f', materialType: 'PLA' };
const ORANGE = { index: 2, colorHex: '#e8621d', materialType: 'PETG' };

const read = async (...options: Parameters<typeof bambuFile>) =>
  readPrintFile(await bambuFile(...options));
/** One object, with these parts, on a plate. */
const oneObject = (parts: string, own: Record<string, string | number> = { extruder: 1 }) =>
  `<object id="3">${metadata({ name: 'Lamp', ...own })}${parts}</object>${bambuPlate(1, [[3, 0]])}`;
/** Which filaments are used, and for which parts. */
const usedBy = async (...options: Parameters<typeof bambuFile>) =>
  Object.fromEntries((await read(...options)).filaments.map(({ index, parts }) => [index, parts]));

describe('a Bambu Studio project', () => {
  it('has the colors, materials and parts of the filaments it uses, and no grams', async () => {
    expect(await read()).toEqual({
      name: 'lamp.3mf',
      kind: 'model',
      bedCount: 1,
      filaments: [
        { ...BLACK, parts: ['Body'] },
        { ...ORANGE, parts: ['Lid'] },
      ],
      picture: undefined,
    });
  });

  it("takes the filament of the whole for a part that has none of its own, and its name when it's the only one", async () => {
    expect(await usedBy('a.3mf', { config: oneObject(bambuPart(1), { extruder: 2 }) })).toEqual({
      2: ['Lamp'],
    });
    expect(await usedBy('a.3mf', { config: oneObject('', {}) })).toEqual({ 1: ['Lamp'] });
  });

  it("has the filament for one kind of line, also when it's chosen for the whole project", async () => {
    const config = oneObject(
      bambuPart(1, { name: 'A', wall_filament: 3 }) + bambuPart(2, { name: 'B', extruder: 2 }),
    );
    expect(await usedBy('a.3mf', { config })).toEqual({ 1: ['A'], 2: ['B'], 3: ['A'] });
    expect(await usedBy('a.3mf', { config, settings: { sparse_infill_filament: '4' } })).toEqual({
      1: ['A'],
      2: ['B'],
      3: ['A'],
      4: ['A', 'B'],
    });
  });

  it('knows the names OrcaSlicer has for those', async () => {
    const settings = { outer_wall_filament_id: '0', top_surface_filament_id: '3' };
    expect(await usedBy('a.3mf', { settings })).toEqual({
      1: ['Body'],
      2: ['Lid'],
      3: ['Body', 'Lid'],
    });
  });

  it("leaves out what isn't printed, and has what a modifier changes", async () => {
    const config = oneObject(
      bambuPart(1, { extruder: 2 }) +
        bambuPart(5, { extruder: 3 }, 'modifier_part') +
        // This one only changes other settings.
        bambuPart(6, {}, 'modifier_part') +
        bambuPart(7, { extruder: 4 }, 'negative_part') +
        bambuPart(8, { extruder: 4 }, 'support_blocker'),
    );
    expect(await usedBy('a.3mf', { config })).toEqual({ 2: ['Lamp'], 3: ['Lamp'] });
  });

  it('has the filament for supports only when there are some', async () => {
    const settings = { support_interface_filament: '3', support_filament: '0' };
    expect(Object.keys(await usedBy('a.3mf', { settings }))).toEqual(['1', '2']);
    expect(
      Object.keys(await usedBy('a.3mf', { settings: { ...settings, enable_support: '1' } })),
    ).toEqual(['1', '2', '3']);
  });

  it('has the filaments a part is painted with', async () => {
    const painted = (id: number, code: string) =>
      `<object id="${id}"><mesh><triangles><triangle v1="0" v2="1" v3="2" paint_color="${code}"/></triangles></mesh></object>`;
    const shapes = { '3D/Objects/lamp_1.model': painted(1, '0C') + painted(2, '1C') };
    expect(await usedBy('a.3mf', { shapes })).toEqual({
      1: ['Body'],
      2: ['Lid'],
      3: ['Body'],
      4: ['Lid'],
    });
  });

  it('knows a fiber-filled filament by its plastic, and that a clear one has no color', async () => {
    const settings = {
      filament_colour: ['#FFFFFF00', '#2F78C4FF'],
      filament_type: ['PA-CF', 'PETG-CF'],
    };
    expect((await read('a.3mf', { settings })).filaments).toEqual([
      { index: 1, colorHex: undefined, materialType: undefined, parts: ['Body'] },
      { index: 2, colorHex: '#2f78c4', materialType: 'PETG', parts: ['Lid'] },
    ]);
  });

  it('shows the picture of its first plate', async () => {
    const more = { 'Metadata/plate_1.png': 'picture' };
    expect(await (await read('a.3mf', { more })).picture?.text()).toBe('picture');
  });
});

describe('with several plates', () => {
  const object = (id: number, extruder: number) =>
    `<object id="${id}">${metadata({ name: `Part ${id}`, extruder })}</object>`;
  const item = (id: number, more = '') => `<item objectid="${id}"${more}/>`;
  const model = (...items: string[]) =>
    `<object id="1"></object><object id="2"></object><build>${items.join('')}</build>`;
  const bedsOf = async (...options: Parameters<typeof bambuFile>) => {
    const { bedCount, filaments } = await read(...options);
    return { bedCount, beds: filaments.map(({ index, onBeds }) => [index, onBeds]) };
  };
  const config = object(1, 1) + object(2, 2);

  it('says which filament is on which, by the copies on it', async () => {
    const plates =
      bambuPlate(1, [[1, 0]]) +
      bambuPlate(2, [
        [1, 1],
        [2, 0],
      ]);
    expect(
      await bedsOf('a.3mf', { config: config + plates, model: model(item(1), item(1), item(2)) }),
    ).toEqual({
      bedCount: 2,
      beds: [
        [1, [1, 2]],
        [2, [2]],
      ],
    });
  });

  it('leaves out an empty plate, what stands beside them and what is switched off', async () => {
    const plates =
      bambuPlate(1, []) +
      bambuPlate(2, [
        [1, 0],
        [1, 1],
      ]) +
      bambuPlate(3, [[1, 2]]);
    const items = [item(1, ' printable="0"'), item(1), item(1), item(2)];
    expect(await bedsOf('a.3mf', { config: config + plates, model: model(...items) })).toEqual({
      bedCount: 2,
      beds: [[1, [1, 2]]],
    });
  });

  it('puts a color change on its own plate', async () => {
    const plates = bambuPlate(1, [[1, 0]]) + bambuPlate(2, [[2, 0]]);
    const more = {
      'Metadata/custom_gcode_per_layer.xml': `<?xml version="1.0"?><custom_gcodes_per_layer><plate><plate_info id="1"/><layer top_z="2" type="1" extruder="1" color=""/></plate><plate><plate_info id="2"/><layer top_z="4" type="0" extruder="2" color="#112233"/><layer top_z="5" type="2" extruder="3" color="#FFFFFF"/></plate></custom_gcodes_per_layer>`,
    };
    const { filaments } = await read('a.3mf', {
      config: config + plates,
      model: model(item(1), item(2)),
      more,
    });
    expect(filaments.map(({ colorHex, onBeds }) => [colorHex, onBeds])).toEqual([
      ['#26272f', [1]],
      ['#e8621d', [2]],
      ['#112233', [2]],
      ['#ffffff', [2]],
    ]);
  });

  it("is one bed when the file doesn't say what is where", async () => {
    expect((await read('a.3mf', { config, model: model(item(1), item(2)) })).bedCount).toBe(1);
  });
});

it.each([
  [
    'nothing on a plate',
    { config: bambuPlate(1, [[9, 0]]) },
    "There's nothing to print in this file.",
  ],
  [
    'a sliced file',
    { config: bambuPlate(1, [], { gcode_file: 'Metadata/plate_1.gcode' }), model: '<build/>' },
    "Sliced files from Bambu Studio and OrcaSlicer can't be read yet. Add the project they were made from.",
  ],
  ["a shape that isn't there", { shapes: {} }, 'This file is damaged.'],
  [
    'settings that break off',
    { more: { 'Metadata/project_settings.config': '{' } },
    'This file is damaged.',
  ],
])("says why it can't be read: %s", async (_what, options, message) => {
  await expect(read('a.3mf', options)).rejects.toMatchObject({ name: 'UnreadableFile', message });
});

it('tells two parts with the same shape apart', () => {
  const part = (id: number, filament: number) => ({ id, filaments: [filament], isSeen: true });
  const parts = [part(1, 1), part(1, 2), part(2, 3)];
  expect(matchParts(parts, [1, 2, 1, 9]).map((match) => match?.filaments[0])).toEqual([
    1,
    3,
    2,
    undefined,
  ]);
});
