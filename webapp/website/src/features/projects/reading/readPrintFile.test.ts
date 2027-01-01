import {
  binaryGcodeFile,
  gcodeFile,
  metadata,
  object,
  projectFile,
  type ProjectOptions,
  TWO_COLORS,
  zipFile,
} from '../../../test/printFiles';
import { paintedWith } from './painting';
import { readPrintFile } from './readPrintFile';

const BLACK = { index: 1, colorHex: '#26272f', materialType: 'PLA' };
const ORANGE = { index: 2, colorHex: '#e8621d', materialType: 'PETG' };
const WHITE = { index: 3, colorHex: '#ffffff', materialType: 'PLA' };

const oneObject = (own: Record<string, string | number> = {}, volumes = '') => ({
  objects: volumes
    ? `<object id="1" instances_count="1">${metadata({ name: 'Body', ...own })}${volumes}</object>`
    : object(1, 'Body', own),
  model: '<object id="1"></object><item objectid="1"/>',
});
const volume = (name: string, own: Record<string, string | number> = {}) =>
  `<volume>${metadata({ name, volume_type: 'ModelPart', ...own })}</volume>`;

describe('a PrusaSlicer project', () => {
  it('has the colors, materials and parts of the filaments it uses, and no grams', async () => {
    expect(await readPrintFile(await projectFile())).toEqual({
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

  it('shows a color set for a tool instead of the filament’s own', async () => {
    const settings = { ...TWO_COLORS, extruder_colour: ';#00FF00' };
    const { filaments } = await readPrintFile(await projectFile('lamp.3mf', { settings }));
    expect(filaments.map(({ colorHex }) => colorHex)).toEqual(['#26272f', '#00ff00']);
  });

  describe('knows a color that PrusaSlicer filled in', () => {
    const MMU = '#FF8000;#DB5182;#3EC0FF;#FF4F4F;#FBEB7D';
    it.each([
      ['on every tool', { extruder_colour: MMU }, [true, true]],
      ['on a printer with fewer tools', { extruder_colour: '#FF8000;#DB5182' }, [true, true]],
      ['not once one is changed', { extruder_colour: MMU.replace('#3EC0FF', '#000000') }, []],
      ['in a filament profile', { filament_colour: '#FF8000;#E8621D' }, [true, undefined]],
      [
        'not under the color of a tool',
        { extruder_colour: '#111111;#222222', filament_colour: '#FF8000;#FF8000' },
        [],
      ],
    ])('%s', async (_where, own, expected) => {
      const file = await projectFile('lamp.3mf', { settings: { ...TWO_COLORS, ...own } });
      const { filaments } = await readPrintFile(file);
      expect(filaments).toHaveLength(2);
      expect(filaments.map(({ isStarterColor }) => isStarterColor)).toEqual(
        expected.length > 0 ? expected : [undefined, undefined],
      );
    });

    it('but not for a color set at a height', async () => {
      const heights = '<code print_z="10" type="0" extruder="1" color="#112233" gcode="M600"/>';
      const settings = { ...TWO_COLORS, extruder_colour: MMU };
      const { filaments } = await readPrintFile(
        await projectFile('lamp.3mf', { ...oneObject(), settings, heights }),
      );
      expect(filaments.map(({ isStarterColor }) => isStarterColor)).toEqual([true, undefined]);
    });
  });

  it('knows how many beds it fills', async () => {
    expect((await readPrintFile(await projectFile('lamp.3mf', { beds: 3 }))).bedCount).toBe(3);
  });

  it.each([
    [
      'pieces with their own',
      oneObject({ extruder: 1 }, volume('Base.stl') + volume('Logo', { extruder: 3 })),
      [
        { ...BLACK, parts: ['Base'] },
        { ...WHITE, parts: ['Logo'] },
      ],
    ],
    [
      'a modifier with its own',
      oneObject(
        {},
        volume('Base') + volume('Top half', { volume_type: 'ParameterModifier', extruder: 2 }),
      ),
      [
        { ...BLACK, parts: ['Base'] },
        { ...ORANGE, parts: ['Top half'] },
      ],
    ],
    [
      'a hole, which has none',
      oneObject(
        {},
        volume('Base') + volume('Hole', { volume_type: 'NegativeVolume', extruder: 2 }),
      ),
      [{ ...BLACK, parts: ['Body'] }],
    ],
    [
      'infill in another one',
      oneObject({ infill_extruder: 2 }),
      [
        { ...BLACK, parts: ['Body'] },
        { ...ORANGE, parts: ['Body'] },
      ],
    ],
    [
      'supports in another one',
      oneObject({ support_material: 1, support_material_interface_extruder: 3 }),
      [
        { ...BLACK, parts: ['Body'] },
        { ...WHITE, parts: [] },
      ],
    ],
    [
      'supports that are off',
      oneObject({ support_material_interface_extruder: 3 }),
      [{ ...BLACK, parts: ['Body'] }],
    ],
  ])('counts %s', async (_what, options, expected) => {
    expect((await readPrintFile(await projectFile('lamp.3mf', options))).filaments).toEqual(
      expected,
    );
  });

  describe('with several beds', () => {
    const at = (x: number, ...ids: number[]) =>
      ids.map((id) => `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${x} 90 5"/>`).join('');
    const read = async (more: ProjectOptions) => {
      const settings = {
        ...TWO_COLORS,
        bed_shape: '0x0,250x0,250x210,0x210',
        ...more.settings,
      };
      const file = await projectFile('lamp.3mf', { beds: 2, ...more, settings });
      return (await readPrintFile(file)).filaments.map(({ index, colorHex, onBeds }) => [
        ...[index, colorHex, onBeds],
      ]);
    };

    it('says which ones each filament is on', async () => {
      expect(await read({ model: at(100, 1) + at(450, 2) })).toEqual([
        [1, '#26272f', [1]],
        [2, '#e8621d', [2]],
      ]);
    });

    it('also for copies, supports, the wipe tower and color changes', async () => {
      const twice = object(1, 'Body').replace('instances_count="1"', 'instances_count="2"');
      const colorChange = '<code print_z="2" type="0" extruder="1" color="#00FF00"/>';
      expect(
        await read({
          settings: { wipe_tower: '1', wipe_tower_extruder: '4' },
          objects:
            twice +
            object(3, 'Lid', { extruder: 2, support_material: 1, support_material_extruder: 3 }),
          model: at(100, 1) + at(450, 2, 3),
          more: {
            'Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml': `<?xml version="1.0" encoding="utf-8"?>
<custom_gcodes_per_print_z bed_idx="0"/><custom_gcodes_per_print_z bed_idx="1">${colorChange}</custom_gcodes_per_print_z>`,
          },
        }),
      ).toEqual([
        [1, '#26272f', [1, 2]],
        [1, '#00ff00', [2]],
        [2, '#e8621d', [2]],
        [3, '#ffffff', [2]],
        [4, undefined, [2]],
      ]);
    });

    it('says nothing when a part is off the beds, or there is one bed', async () => {
      const without = [
        [1, '#26272f', undefined],
        [2, '#e8621d', undefined],
      ];
      expect(await read({ model: at(100, 1) + at(800, 2) })).toEqual(without);
      expect(await read({ beds: 1, model: at(100, 1, 2) })).toEqual(without);
      expect(await read({ model: at(100, 1, 2), settings: { bed_shape: '' } })).toEqual(without);
    });
  });

  it('counts painted areas', async () => {
    const { objects } = oneObject();
    const model =
      '<object id="1"><triangle v1="0" slic3rpe:mmu_segmentation="8"/><triangle/></object><item objectid="1"/>';
    const { filaments } = await readPrintFile(await projectFile('lamp.3mf', { objects, model }));
    expect(filaments).toEqual([
      { ...BLACK, parts: ['Body'] },
      { ...ORANGE, parts: ['Body'] },
    ]);
  });

  it('leaves out an object that isn’t printed', async () => {
    const model =
      '<object id="1"></object><object id="2"></object><item objectid="1" printable="0"/><item objectid="2" printable="1"/>';
    const { filaments } = await readPrintFile(await projectFile('lamp.3mf', { model }));
    expect(filaments).toEqual([{ ...ORANGE, parts: ['Lid'] }]);
  });

  it('has both colors when one is changed for another partway', async () => {
    const heights =
      '<code print_z="10.1" type="0" extruder="1" color="#E8621D" gcode="M600"/><code print_z="12" type="1" extruder="1" color="#112233"/><code print_z="15" type="2" extruder="3"/>';
    const { filaments } = await readPrintFile(
      await projectFile('lamp.3mf', { ...oneObject(), heights }),
    );
    expect(filaments).toEqual([
      { ...BLACK, parts: ['Body'] },
      { ...BLACK, colorHex: '#e8621d', parts: ['Body'] },
      { ...WHITE, parts: [] },
    ]);
  });

  it('says nothing about a color or material it doesn’t know', async () => {
    const settings = { ...TWO_COLORS, filament_colour: ';#E8621D', filament_type: 'NYLON;FLEX' };
    const { filaments } = await readPrintFile(await projectFile('lamp.3mf', { settings }));
    expect(filaments).toEqual([
      { index: 1, colorHex: undefined, materialType: undefined, parts: ['Body'] },
      { index: 2, colorHex: '#e8621d', materialType: 'TPU', parts: ['Lid'] },
    ]);
  });

  it('has its picture', async () => {
    const file = await projectFile('lamp.3mf', { more: { 'Metadata/thumbnail.png': 'picture' } });
    const { picture } = await readPrintFile(file);
    expect(picture?.type).toBe('image/png');
    expect(await picture?.text()).toBe('picture');
  });
});

it('a plain model has one filament per color it names', async () => {
  const file = await zipFile('part.3mf', {
    '3D/3dmodel.model':
      '<model><basematerials id="9"><base name="Red" displaycolor="#C22F2FFF"/><base name="Blue" displaycolor="#2F78C4FF"/></basematerials><object id="1" name="Cap &amp; pin" pid="9" pindex="1"></object><object id="2" name="Knob"></object><item objectid="1"/><item objectid="2"/></model>',
  });
  expect((await readPrintFile(file)).filaments).toEqual([
    { index: 1, colorHex: '#2f78c4', parts: ['Cap & pin'] },
    { index: 2, colorHex: undefined, parts: ['Knob'] },
  ]);
});

describe('a sliced file', () => {
  const expected = [
    { ...BLACK, grams: 10.85, parts: [] },
    { ...ORANGE, grams: 5.52, parts: [] },
  ];

  it('has the grams of each filament, as text', async () => {
    const { picture, ...file } = await readPrintFile(gcodeFile());
    expect(file).toEqual({ name: 'lamp.gcode', kind: 'sliced', bedCount: 1, filaments: expected });
    expect(picture).toMatchObject({ type: 'image/png', size: 8 });
  });

  it('has the grams of each filament, as binary, with its largest picture', async () => {
    const { picture, ...file } = await readPrintFile(await binaryGcodeFile());
    expect(file).toEqual({ name: 'lamp.bgcode', kind: 'sliced', bedCount: 1, filaments: expected });
    expect(await picture?.text()).toBe('a larger one');
  });

  it('leaves out the ones it doesn’t use', async () => {
    const file = await binaryGcodeFile('lamp.bgcode', '0, 5.52, 0.00');
    expect((await readPrintFile(file)).filaments).toEqual([{ ...ORANGE, grams: 5.52, parts: [] }]);
  });

  it('has no grams when the slicer had no density to work with', async () => {
    const { filaments } = await readPrintFile(gcodeFile('lamp.gcode', '0.00, 5.52'));
    expect(filaments.map(({ grams }) => grams)).toEqual([undefined, 5.52]);
  });
});

describe('a file it can’t use', () => {
  const file = (name: string, content = 'Not that kind of file.') => new File([content], name);

  it.each([
    ['another kind', () => file('lamp.stl'), 'Only 3MF and G-code files can be read.'],
    ['a zip that isn’t one', () => file('lamp.3mf'), 'This file is damaged, or not a 3MF file.'],
    ['an empty one', () => file('lamp.3mf', ''), 'This file is damaged, or not a 3MF file.'],
    [
      'a zip without a model',
      () => zipFile('a.3mf', { 'a.txt': '' }),
      "There's no model in this file.",
    ],
    [
      'settings that break off',
      () => projectFile('a.3mf', { objects: '<object' }),
      'This file is damaged.',
    ],
    [
      'another slicer’s project',
      () => projectFile('a.3mf', { more: { 'Metadata/project_settings.config': '{}' } }),
      "Projects from Bambu Studio and OrcaSlicer can't be read yet.",
    ],
    [
      'nothing on the bed',
      () => projectFile('a.3mf', { objects: '' }),
      "There's nothing to print in this file.",
    ],
    [
      'G-code without a summary',
      () => file('a.gcode', 'G28'),
      "This file doesn't say which filament it uses.",
    ],
    [
      'binary G-code that isn’t',
      () => file('a.bgcode'),
      'This file is damaged, or not a binary G-code file.',
    ],
  ])('says why: %s', async (_what, make, message) => {
    await expect(readPrintFile(await make())).rejects.toMatchObject({
      name: 'UnreadableFile',
      message,
    });
  });

  it('says so when a packed file breaks off', async () => {
    const whole = await projectFile();
    const bytes = new Uint8Array(await whole.arrayBuffer());
    const path = 'Metadata/Slic3r_PE.config';
    const packed = new TextDecoder('latin1').decode(bytes).indexOf(path) + path.length;
    bytes.fill(0xff, packed, packed + 20);
    await expect(readPrintFile(new File([bytes], 'a.3mf'))).rejects.toThrow(
      'This file is damaged.',
    );
  });
});

it.each([
  ['0', []],
  ['8', [2]],
  // From the last digit: split in three, then 1, nothing, and 5 in two digits.
  ['2C042', [1, 5]],
])('paint %s stands for the filaments %j', (code, expected) => {
  expect([...paintedWith(code)].sort()).toEqual(expected);
});
