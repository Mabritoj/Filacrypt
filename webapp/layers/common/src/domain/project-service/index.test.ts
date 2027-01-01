import { parseInput } from 'input-validation';
import { createFakeTable, type FakeTable } from '../../../test/fakeTable.js';
import { fileChangeSchema, filamentChangeSchema, newFileSchema, ProjectService, type NewFile } from './index.js';

const WS = 'WORKSPACE#ws-1';
const PICTURE = 'data:image/webp;base64,UklGRg==';
const BLACK = { colorHex: '#26272f', materialType: 'PLA' };
const ORANGE = { colorHex: '#e8621d', materialType: 'PETG' };

let table: FakeTable;
let service: ProjectService;
let id: string;

/** A file as the API hands it over, with what's left out filled in. */
const input = (more: object = {}): NewFile =>
  parseInput(newFileSchema, {
    name: 'lamp.3mf',
    kind: 'model',
    bedCount: 1,
    filaments: [
      { index: 1, ...BLACK, parts: ['Base'] },
      { index: 2, ...ORANGE, parts: ['Shade'] },
    ],
    beds: [],
    ...more,
  });
const add = async (more?: object) => (await service.addFile('ws-1', id, input(more), 'user-1')).file;
const read = async () => (await service.getProject('ws-1', id))!;
const choose = (filament: object, ...spoolIds: string[]) =>
  service.changeFilament('ws-1', id, parseInput(filamentChangeSchema, { ...filament, spoolIds }));
const correct = (filament: object, correction: object) =>
  service.changeFilament('ws-1', id, parseInput(filamentChangeSchema, { ...filament, correction }));
const bed = (name: string, grams = 10, printed = 0) => ({ name, grams: [{ index: 1, grams }], printed });

beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  // Each look at the clock is a moment later, so nothing here depends on how fast a test runs.
  let now = Date.parse('2026-12-30T10:00:00.000Z');
  jest.spyOn(Date.prototype, 'toISOString').mockImplementation(() => `2026-12-30T10:00:00.${String(now++ % 1000).padStart(3, '0')}Z`);
  table = createFakeTable();
  service = new ProjectService({ table });
  ({ id } = await service.createProject('ws-1', { name: 'Desk lamp' }, 'user-1'));
});
afterEach(() => jest.restoreAllMocks());

test('a new project is empty, and stays in its own workspace', async () => {
  expect(await read()).toEqual({
    id, workspaceId: 'ws-1', name: 'Desk lamp', choices: [], files: [], createdBy: 'user-1', createdAt: expect.any(String), updatedAt: expect.any(String),
  });
  expect(await service.getProject('ws-2', id)).toBeNull();
  expect(await service.listProjects('ws-2')).toEqual([]);
});

describe('files', () => {
  it('are kept in the order they were added, and shown by the first picture', async () => {
    const base = await add({ name: 'base.3mf' });
    const shade = await add({ name: 'shade.3mf', picture: PICTURE });

    expect(await read()).toMatchObject({ picture: PICTURE, files: [base, shade] });
    expect(base).toMatchObject({ projectId: id, copies: 1, printed: 0, addedBy: 'user-1' });
    // The list has the project's picture, and leaves out those of its files.
    const [listed] = await service.listProjects('ws-1');
    expect(listed).toMatchObject({ picture: PICTURE, files: [{ name: 'base.3mf' }, { name: 'shade.3mf' }] });
    expect(listed.files[1]).not.toHaveProperty('picture');

    await service.deleteFile('ws-1', id, shade.id);
    expect(await read()).not.toHaveProperty('picture');
  });

  it('can take the place of others, which keeps the spools', async () => {
    const before = await add();
    await choose(BLACK, 'galaxy');
    const after = await add({ beds: [bed('lamp.bgcode')], replaces: [before.id] });
    expect(await read()).toMatchObject({ files: [after], choices: [{ ...BLACK, spoolIds: ['galaxy'] }] });
    expect(table.items().filter(({ type }) => type === 'PROJECTFILE')).toHaveLength(1);
  });

  it('can have copies for each bed', async () => {
    const beds = [{ ...bed('one', 10, 3), number: 1 }, { ...bed('two', 20, 3), number: 2 }, bed('which', 5, 3)];
    const file = await add({ copies: 3, bedCount: 4, beds, printed: 3 });
    const saved = await service.updateFile('ws-1', id, file.id, { copies: 1, bedCopies: [1, 4, 2, 1] });
    expect(saved).toMatchObject({ copies: 1, bedCopies: [1, 4, 2, 1], printed: 3, beds: [{ printed: 1 }, { printed: 3 }, { printed: 3 }] });
    await expect(service.updateFile('ws-1', id, file.id, { bedCopies: [1, 2] })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('never have more printed than there are copies', async () => {
    const file = await add({ copies: 3, printed: 2, beds: [bed('one', 10, 3), bed('two', 20, 1)] });
    expect(await service.updateFile('ws-1', id, file.id, { copies: 2 })).toMatchObject({ copies: 2, printed: 2, beds: [{ printed: 2 }, { printed: 1 }] });
  });

  it('refuse a filament on a bed they don’t have', async () => {
    const filaments = [{ index: 1, parts: [], onBeds: [1, 3] }];
    await expect(add({ bedCount: 2, filaments })).rejects.toMatchObject({ statusCode: 400, details: { fields: [{ field: 'filaments.0.onBeds' }] } });
    await expect(add({ bedCount: 3, filaments })).resolves.toMatchObject({ filaments });
  });

  it('take the beds of their filaments later', async () => {
    const filaments = [
      { index: 1, colorHex: '#000000', parts: ['Base'] },
      { index: 2, parts: [] },
    ];
    const file = await add({ bedCount: 2, beds: [], filaments });
    const update = (filamentBeds: number[][]) => service.updateFile('ws-1', id, file.id, { filamentBeds });
    await expect(update([[1]])).rejects.toMatchObject({ statusCode: 400, details: { fields: [{ field: 'filamentBeds' }] } });
    await expect(update([[1], [3]])).rejects.toMatchObject({ statusCode: 400, details: { fields: [{ field: 'filaments.1.onBeds' }] } });
    const updated = await update([[1, 2], [2]]);
    expect(updated.filaments).toEqual([
      { ...filaments[0], onBeds: [1, 2] },
      { ...filaments[1], onBeds: [2] },
    ]);
    expect(updated).not.toHaveProperty('filamentBeds');
  });

  it('have one sliced file for each bed', async () => {
    const file = await add({ bedCount: 2, beds: [] });
    const update = (...numbers: number[]) =>
      service.updateFile('ws-1', id, file.id, { beds: numbers.map((number) => ({ name: `bed ${number}`, number, grams: [], printed: 0 })) });
    await expect(update(1, 3)).rejects.toMatchObject({ statusCode: 400, details: { fields: [{ field: 'beds.1.number' }] } });
    expect((await update(2, 1)).beds.map(({ number }) => number)).toEqual([2, 1]);
  });

  it('refuse grams for a filament they don’t have', async () => {
    await expect(add({ beds: [bed('one'), { name: 'two', grams: [{ index: 3, grams: 5 }] }] })).rejects.toMatchObject({
      message: "beds.1.grams is for a filament this file doesn't have",
    });
    const file = await add();
    await expect(service.updateFile('ws-1', id, file.id, { beds: [{ name: 'one', grams: [{ index: 9, grams: 1 }], printed: 0 }] })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('stop at 50', async () => {
    const first = await add();
    for (let i = 1; i < 50; i++) await add();
    await expect(add()).rejects.toMatchObject({ code: 'PROJECT_FULL' });
    await expect(add({ replaces: [first.id] })).resolves.toBeDefined();
  });

  it('that aren’t there can’t be changed or removed', async () => {
    await expect(service.updateFile('ws-1', id, 'gone', { copies: 2 })).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'File not found' });
    await expect(service.deleteFile('ws-1', id, 'gone')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.deleteFile('ws-1', 'gone', 'gone')).rejects.toMatchObject({ message: 'Project not found' });
  });
});

describe('the spools for a filament', () => {
  it('are kept in the order they were chosen, and can all go', async () => {
    await add();
    await choose(BLACK, 'jet', 'galaxy');
    await choose(ORANGE, 'prusa');
    await choose(BLACK, 'galaxy');
    expect((await read()).choices).toEqual([{ ...ORANGE, spoolIds: ['prusa'] }, { ...BLACK, spoolIds: ['galaxy'] }]);
    await choose(BLACK);
    expect((await read()).choices).toEqual([{ ...ORANGE, spoolIds: ['prusa'] }]);
  });

  it('go with the last file that needs them', async () => {
    const file = await add();
    await choose(BLACK, 'jet');
    await service.deleteFile('ws-1', id, file.id);
    expect((await read()).choices).toEqual([]);
  });

  it('can be for one whose color or material the file doesn’t say', async () => {
    await add({ filaments: [{ index: 1, parts: [] }] });
    await choose({ colorHex: null, materialType: null }, 'jet');
    expect((await read()).choices).toEqual([{ spoolIds: ['jet'] }]);
  });
});

describe('correcting a filament', () => {
  it('changes it in every file, and keeps its spools', async () => {
    const [lamp, other] = [await add(), await add({ name: 'knob.3mf', filaments: [{ index: 4, ...ORANGE, parts: ['Knob'] }] })];
    await choose(BLACK, 'jet');
    await correct({ colorHex: '#26272F', materialType: 'PLA' }, { colorHex: '#FFFFFF', materialType: 'ASA' });

    const { files, choices } = await read();
    expect(files[0].filaments).toEqual([{ index: 1, colorHex: '#ffffff', materialType: 'ASA', parts: ['Base'] }, lamp.filaments[1]]);
    expect(files[1]).toEqual(other);
    expect(choices).toEqual([{ colorHex: '#ffffff', materialType: 'ASA', spoolIds: ['jet'] }]);
  });

  it('makes it one with the filament it turns out to be, with the spools of both', async () => {
    await add();
    await choose(BLACK, 'jet', 'galaxy');
    await choose(ORANGE, 'prusa', 'jet');
    await correct(ORANGE, BLACK);

    const { files, choices } = await read();
    expect(files[0].filaments.map(({ colorHex, materialType }) => ({ colorHex, materialType }))).toEqual([BLACK, BLACK]);
    expect(choices).toEqual([{ ...BLACK, spoolIds: ['jet', 'galaxy', 'prusa'] }]);
  });

  it('settles a color the slicer filled in, also when it stays the same', async () => {
    const STARTER = { ...ORANGE, isStarterColor: true };
    // The same orange in two files: chosen in one, filled in by the slicer in the other.
    await add({ filaments: [{ index: 1, ...ORANGE, parts: ['Shade'] }] });
    await add({ filaments: [{ index: 1, ...STARTER, parts: ['Knob'] }] });
    await choose(STARTER, 'prusa');
    expect((await read()).choices).toEqual([{ ...STARTER, spoolIds: ['prusa'] }]);

    await correct(STARTER, BLACK);
    const { files, choices } = await read();
    expect(files.map(({ filaments }) => filaments)).toEqual([
      [{ index: 1, ...ORANGE, parts: ['Shade'] }],
      [{ index: 1, ...BLACK, parts: ['Knob'] }],
    ]);
    expect(choices).toEqual([{ ...BLACK, spoolIds: ['prusa'] }]);

    await add({ filaments: [{ index: 1, ...STARTER, parts: ['Clip'] }] });
    await correct(STARTER, ORANGE);
    expect((await read()).files[2].filaments).toEqual([{ index: 1, ...ORANGE, parts: ['Clip'] }]);
  });

  it('keeps the beds it is used on', async () => {
    await add({ bedCount: 2, filaments: [{ index: 1, ...BLACK, parts: ['Base'], onBeds: [1, 2] }] });
    await correct(BLACK, ORANGE);
    expect((await read()).files[0].filaments).toEqual([{ index: 1, ...ORANGE, parts: ['Base'], onBeds: [1, 2] }]);
  });

  it('into what it is already changes nothing', async () => {
    await add();
    const before = table.items();
    await correct(BLACK, BLACK);
    expect(table.items()).toEqual(before);
  });

  it('is refused when it isn’t in the project any more', async () => {
    await add();
    await correct(ORANGE, BLACK);
    await expect(choose(ORANGE, 'prusa')).rejects.toMatchObject({ code: 'FILAMENT_CHANGED' });
  });
});

describe('two people at the same moment', () => {
  it('both have their change saved', async () => {
    const file = await add();
    table.beforeNextTransaction(async () => {
      await service.updateFile('ws-1', id, file.id, { copies: 4 });
    });
    await choose(BLACK, 'jet');
    expect(await read()).toMatchObject({ files: [{ copies: 4 }], choices: [{ spoolIds: ['jet'] }] });
  });

  it('one deletes the project: the other’s change isn’t left behind', async () => {
    table.beforeNextTransaction(() => service.deleteProject('ws-1', id));
    await expect(add()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(table.items()).toEqual([]);
  });

  it('gives up when it never gets a turn', async () => {
    jest.spyOn(table, 'transactWrite').mockRejectedValue(
      Object.assign(new Error(), { CancellationReasons: [{ Code: 'ConditionalCheckFailed' }] }),
    );
    await expect(add()).rejects.toMatchObject({ code: 'PROJECT_CHANGED' });
    expect(table.transactWrite).toHaveBeenCalledTimes(4);
  });
});

test('renaming a project, and deleting it with its files', async () => {
  const other = await service.createProject('ws-1', { name: 'Vase' }, 'user-1');
  await add();
  await service.renameProject('ws-1', id, { name: 'Lamp' });
  expect((await service.listProjects('ws-1')).map(({ name }) => name)).toEqual(['Lamp', 'Vase']);

  await service.deleteProject('ws-1', id);
  expect(table.items()).toEqual([expect.objectContaining({ PK: WS, SK: `PROJECT#${other.id}` })]);
});

describe('input', () => {
  const problem = (schema: Parameters<typeof parseInput>[0], value: unknown) => {
    try {
      parseInput(schema, value);
      return undefined;
    } catch (err) {
      return (err as Error).message;
    }
  };
  const file = { name: 'a.3mf', kind: 'model', bedCount: 1, filaments: [{ index: 1, parts: [] }], beds: [] };

  it.each([
    [{ ...file, picture: 'https://example.com/a.png' }, 'picture must be a small WebP, JPEG or PNG as a data URL'],
    [{ ...file, picture: 'data:image/svg+xml;base64,PHN2Zz4=' }, 'picture must be a small WebP, JPEG or PNG as a data URL'],
    [{ ...file, filaments: [] }, 'filaments must have at least 1'],
    [{ ...file, beds: [bed('one'), bed('one')] }, 'beds has the same sliced file twice'],
    [{ ...file, filaments: [{ index: 1, colorHex: 'red', parts: [] }] }, 'filaments.0.colorHex must be a color, such as #cf9161'],
  ])('a file: %#', (value, message) => {
    expect(problem(newFileSchema, value)).toBe(message);
  });

  it('a filament takes either spools or a correction', () => {
    expect(problem(filamentChangeSchema, BLACK)).toBe('needs either spoolIds or correction');
    expect(problem(filamentChangeSchema, { ...BLACK, spoolIds: [], correction: ORANGE })).toBe('needs either spoolIds or correction');
    expect(problem(filamentChangeSchema, { ...BLACK, spoolIds: ['a', 'a'] })).toBe('spoolIds has the same spool twice');
  });

  it('a change to a file takes only what it says', () => {
    expect(parseInput(fileChangeSchema, { copies: 2 })).toEqual({ copies: 2 });
    expect(problem(fileChangeSchema, { copies: 0 })).toBe('copies must be at least 1');
    const beds = ['one', 'two'].map((name) => ({ name, number: 1, grams: [] }));
    expect(problem(fileChangeSchema, { beds })).toBe('beds has two sliced files for the same bed');
  });
});

describe('stored models', () => {
  const MB = 1024 ** 2;
  const store = (fileId: string, bytes: number) => service.setModel('ws-1', id, fileId, bytes);
  const used = () => (table.item(WS, 'MODELSTORAGE')?.bytes as number | undefined) ?? 0;

  it('count towards what the workspace has, until their file is gone', async () => {
    expect(await used()).toBe(0);
    const [base, shade] = [await add({ name: 'base.3mf' }), await add({ name: 'shade.3mf' })];
    expect(await store(base.id, 58 * MB)).toEqual({ ...base, modelBytes: 58 * MB });
    await store(shade.id, 10 * MB);
    expect(await used()).toBe(68 * MB);
    // Saying it twice doesn't count it twice.
    await store(shade.id, 10 * MB);
    expect(await used()).toBe(68 * MB);

    expect(await service.deleteFile('ws-1', id, shade.id)).toMatchObject({ id: shade.id, modelBytes: 10 * MB });
    expect(await used()).toBe(58 * MB);
    const { replaced } = await service.addFile('ws-1', id, input({ replaces: [base.id] }), 'user-1');
    expect(replaced).toMatchObject([{ id: base.id, modelBytes: 58 * MB }]);
    expect(await used()).toBe(0);
  });

  it('go with their project', async () => {
    const file = await add();
    await store(file.id, 5 * MB);
    expect(await service.deleteProject('ws-1', id)).toMatchObject([{ id: file.id, modelBytes: 5 * MB }]);
    expect(await used()).toBe(0);
  });

  it('are refused once the workspace is full, also when another one gets in first', async () => {
    const [one, two] = [await add({ name: 'one.3mf' }), await add({ name: 'two.3mf' })];
    await store(one.id, 5 * 1024 * MB - 10);
    await expect(store(two.id, 11)).rejects.toMatchObject({ code: 'STORAGE_FULL' });
    await expect(service.requireRoomFor('ws-1', 10)).resolves.toBeUndefined();
    await expect(service.requireRoomFor('ws-1', 11)).rejects.toMatchObject({ statusCode: 409, code: 'STORAGE_FULL' });
    await store(one.id, 5 * 1024 * MB - 20);
    table.beforeNextTransaction(() => void table.seed({ ...table.item(WS, 'MODELSTORAGE'), bytes: 5 * 1024 * MB }));
    await expect(store(two.id, 11)).rejects.toMatchObject({ code: 'STORAGE_FULL' });
    expect((await read()).files[1]).not.toHaveProperty('modelBytes');
  });
});
