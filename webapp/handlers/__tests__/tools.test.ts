/**
 * What an AI model finds out with each tool, and that it never gets to see a
 * workspace the person may not look in. The table's items are real ones, for
 * several workspaces, and every read is answered from whichever partition it
 * asks for.
 */
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { TOOL_DEFINITIONS, ToolService } from 'tool-service';
import { memberItem, spoolItem, storeWith } from '../chat/__tests__/helpers.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const tools = new ToolService();

const MINE = { PK: 'WORKSPACE#ws-1' };
const charge = (spoolId: string | null, usedWeightG: number) => ({ spoolId, usedWeightG, subtractedWeightG: usedWeightG, flags: [] });
const print = (id: string, endedAt: string, overrides: object = {}) => ({
  ...MINE, SK: `PRINT#${id}`, type: 'PRINT', version: 1, id, workspaceId: 'ws-1', printerId: 'mmu', printerName: 'MK3.9', slotWord: 'slot',
  name: `${id}.gcode`, outcome: 'finished', endedAt, recordedBy: 'user-7', recordedAt: endedAt,
  parts: [{ slot: 2, charges: [charge('black', 42)] }],
  ...overrides,
});
const printer = (id: string, name: string, slotCount: number) => ({
  ...MINE, SK: `PRINTER#${id}`, id, workspaceId: 'ws-1', name, slotCount, slotWord: 'slot', createdAt: '2026-01-01T00:00:00.000Z',
});
const project = {
  ...MINE, SK: 'PROJECT#lamp', type: 'PROJECT', version: 3, id: 'lamp', workspaceId: 'ws-1', name: 'Desk lamp',
  choices: [{ colorHex: '#26272f', materialType: 'PLA', spoolIds: ['black', 'deleted'] }],
  createdAt: '2026-07-01T00:00:00.000Z', createdBy: 'user-7', updatedAt: '2026-07-02T00:00:00.000Z',
};
const file = {
  ...MINE, SK: 'PROJECTFILE#lamp#f-1', id: 'f-1', projectId: 'lamp', name: 'lamp.3mf', kind: 'model', bedCount: 1, picture: 'data:image/webp;base64,AAAA',
  filaments: [
    { index: 1, colorHex: '#26272f', materialType: 'PLA', parts: ['Base'] },
    { index: 2, colorHex: '#e8621d', materialType: 'PETG', parts: ['Shade'] },
  ],
  beds: [{ name: 'lamp.bgcode', grams: [{ index: 1, grams: 300 }, { index: 2, grams: 20.5 }], printed: 1 }],
  copies: 4, printed: 0, addedAt: '2026-07-01T00:00:00.000Z', addedBy: 'user-7',
};

const ITEMS = [
  memberItem('member', { read: true }),
  spoolItem('black', { loadedInPrinterId: 'mmu', loadedInSlot: 2 }),
  spoolItem('orange', { brand: 'Polymaker', materialName: 'Orange', materialType: 'PETG', colorHex: '#e8621d', remainingWeightG: 310 }),
  printer('mmu', 'MK3.9', 3),
  printer('core', 'CORE One', 1),
  { ...MINE, SK: 'SLOT#mmu#02', printerId: 'mmu', slot: 2, spoolId: 'black', loadedAt: '2026-12-01T08:00:00.000Z', loadedBy: 'user-7' },
  // Late on the 27th in New York, and already the 28th in UTC.
  print('benchy', '2026-12-28T03:30:00.000Z'),
  print('clips', '2026-12-29T12:00:00.000Z', {
    outcome: 'cancelled',
    parts: [{ slot: 1, charges: [charge('orange', 10.25)] }, { slot: 3, materialType: 'ASA', charges: [charge(null, 5)] }, { slot: 2, charges: [charge('deleted', 1)] }],
  }),
  project,
  file,
  { PK: 'SPOOL#black', SK: 'EVENT#2026-01-01', id: 'e-1', spoolId: 'black', remainingWeightG: 1000, loggedBy: 'user-7', occurredAt: '2026-01-01T00:00:00.000Z' },
  {
    PK: 'SPOOL#black', SK: 'EVENT#2026-12-28', id: 'e-2', spoolId: 'black', printId: 'benchy', printJobName: 'benchy.gcode', outcome: 'finished',
    printerName: 'MK3.9', slotWord: 'slot', slot: 2, usedWeightG: 42, loggedBy: 'user-7', occurredAt: '2026-12-28T03:30:00.000Z',
  },

  // Another workspace of user-1's, the club, and one where they may not look.
  { PK: 'WORKSPACE#ws-1', SK: 'METADATA', name: 'Home' },
  ...['ws-1', 'club', 'closed', 'left'].map((id) => ({ PK: `INDEX#${id}`, SK: 'x', GSI1PK: 'USER#user-1', GSI1SK: `WORKSPACE#${id}` })),
  { PK: 'WORKSPACE#club', SK: 'METADATA', name: 'Print club', lowStockThresholdG: 400 },
  { ...memberItem('admin'), PK: 'WORKSPACE#club' },
  { ...spoolItem('club-spool', { materialName: 'Club Red', colorHex: '#d01010', remainingWeightG: 350 }), PK: 'WORKSPACE#club' },
  { PK: 'WORKSPACE#closed', SK: 'METADATA', name: 'Workshop' },
  { ...memberItem('member', { read: false }), PK: 'WORKSPACE#closed' },
  { ...spoolItem('closed-spool', { materialName: 'SECRET spool' }), PK: 'WORKSPACE#closed' },
  { PK: 'WORKSPACE#left', SK: 'METADATA', name: 'SECRET, and they left it' },

  // Someone else's workspace, in which user-1 isn't a member. Everything in it has SECRET in its name.
  { PK: 'WORKSPACE#ws-2', SK: 'METADATA', name: 'SECRET workspace', lowStockThresholdG: 777 },
  { ...spoolItem('theirs', { materialName: 'SECRET spool' }), PK: 'WORKSPACE#ws-2' },
  { ...printer('their-printer', 'SECRET printer', 1), PK: 'WORKSPACE#ws-2' },
  { ...print('their-print', '2026-12-28T12:00:00.000Z', { name: 'SECRET print' }), PK: 'WORKSPACE#ws-2' },
  { ...project, PK: 'WORKSPACE#ws-2', SK: 'PROJECT#their-project', id: 'their-project', name: 'SECRET project' },
  { ...file, PK: 'WORKSPACE#ws-2', SK: 'PROJECTFILE#their-project#f-2', name: 'SECRET file' },
  { PK: 'SPOOL#theirs', SK: 'EVENT#2026-12-28', printId: 'p', printJobName: 'SECRET history', occurredAt: '2026-12-28T12:00:00.000Z' },
];

let store: ReturnType<typeof storeWith>;
beforeEach(() => {
  ddbMock.reset();
  store = storeWith(ddbMock, ITEMS);
});

/** What one tool tells the model, and which spools it is about. */
async function look(name: string, input: Record<string, unknown> = {}, { timeZone = 'UTC' } = {}) {
  const { result, spoolIds, workspaceId } = await tools.run(name, input, { userId: 'user-1', openWorkspaceId: 'ws-1', timeZone });
  const told = JSON.stringify(result);
  // Who did something is only known by an ID, so it's nothing to tell.
  expect(told).not.toContain('user-7');
  return { found: JSON.parse(told), told, spoolIds, workspaceId };
}

const BLACK = 'Prusament Galaxy Black (PLA)';

describe('workspaces', () => {
  const inWorkspace = TOOL_DEFINITIONS.map(({ name }) => name).filter((name) => name !== 'list_workspaces');
  /** What a model could send to get at someone else's: IDs that exist there. */
  const theirs: Record<string, Record<string, unknown>> = {
    get_spool_details: { spoolId: 'theirs' },
    get_spool_history: { spoolId: 'theirs' },
    get_project: { projectId: 'their-project' },
  };
  const outside = (workspaceId: string) => store.reads().filter((read) => !read.startsWith(`WORKSPACE#${workspaceId} `));

  test('are the ones they are in now, with the one they have open and where they may look', async () => {
    const { found, told } = await look('list_workspaces', { workspaceId: 'ws-2' });

    expect(found).toEqual({
      count: 3,
      workspaces: [
        { workspaceId: 'ws-1', name: 'Home', role: 'member', isOpen: true, mayLook: true },
        { workspaceId: 'club', name: 'Print club', role: 'admin', isOpen: false, mayLook: true },
        { workspaceId: 'closed', name: 'Workshop', role: 'member', isOpen: false, mayLook: false },
      ],
    });
    expect(told).not.toContain('SECRET');
  });

  test.each(inWorkspace)('%s looks in the open one when none is named, and nowhere else', async (name) => {
    const { told } = await look(name, theirs[name]);

    expect(told).not.toMatch(/SECRET|777|Club/);
    expect(outside('ws-1')).toEqual([]);
  });

  test.each(inWorkspace)('%s looks in another one of theirs, and only there', async (name) => {
    const { workspaceId } = await look(name, { workspaceId: 'club', ...theirs[name] });

    expect(workspaceId).toBe('club');
    expect(outside('club')).toEqual([]);
  });

  test('another one has its own spools and its own low-stock threshold', async () => {
    const { found, spoolIds } = await look('search_spools', { workspaceId: 'club', lowStockOnly: true });

    expect(found.spools).toMatchObject([{ materialName: 'Club Red', remainingWeightG: 350 }]);
    expect(spoolIds).toEqual(['club-spool']);
  });

  // Someone else's, one without the Read permission, one they left, and one that doesn't exist.
  describe.each(['ws-2', 'closed', 'left', 'nowhere'])('%s stays shut', (workspaceId) => {
    test.each(inWorkspace)('for %s: only their membership is read', async (name) => {
      const { found, spoolIds } = await look(name, { workspaceId, ...theirs[name] });

      expect(found).toEqual({ error: expect.stringMatching(/^They can't look in that workspace/) });
      expect(spoolIds).toEqual([]);
      expect(store.reads()).toEqual([`WORKSPACE#${workspaceId} MEMBER#user-1`]);
    });
  });

  test.each(['ws-2#MEMBER', '', null, ['club'], { id: 'club' }])('%j is no workspace, and not the open one either', async (workspaceId) => {
    const { found } = await look('get_workspace_summary', { workspaceId });

    expect(found.error).toMatch(/^workspaceId /);
    expect(store.reads()).toEqual([]);
  });

  test('the open one is checked on every call too', async () => {
    store = storeWith(ddbMock, ITEMS.filter((item) => item !== ITEMS[0]));

    expect((await look('search_spools')).found.error).toMatch(/^They can't look/);
  });
});

test('a spool says which printer it is in', async () => {
  const { found } = await look('search_spools', { materialType: 'PLA' });
  expect(found.spools.map(({ id, loadedIn }: Record<string, string>) => [id, loadedIn])).toEqual([['black', 'MK3.9, slot 2'], ['orange', undefined]]);
  expect((await look('get_spool_details', { spoolId: 'black' })).found.loadedIn).toBe('MK3.9, slot 2');
});

describe('a search that finds many spools', () => {
  // 60 in the workspace, with 1 to 60 g left.
  const many = Array.from({ length: 60 }, (_, i) => spoolItem(`many-${i + 1}`, { remainingWeightG: i + 1 }));
  const grams = ({ spools }: { spools: { remainingWeightG: number }[] }) => spools.map(({ remainingWeightG }) => remainingWeightG);
  beforeEach(() => storeWith(ddbMock, [ITEMS[0], ...many]));

  test('lists the 50 with the most left, and counts them all', async () => {
    const { found, spoolIds } = await look('search_spools');

    expect(found).toMatchObject({ count: 60, totalRemainingG: 1830 });
    expect(found.note).toBe(
      'Only the 50 with the most filament left are listed. The totals are for all 60. Search for something narrower to see others.',
    );
    expect(grams(found)).toEqual(Array.from({ length: 50 }, (_, i) => 60 - i));
    expect(spoolIds).toEqual(found.spools.map(({ id }: { id: string }) => id));
  });

  test('starts with the emptiest when the question is what runs low', async () => {
    const { found } = await look('search_spools', { lowStockOnly: true });

    expect(found.count).toBe(60);
    expect(found.note).toMatch(/^Only the 50 with the least filament left are listed\./);
    expect(grams(found)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  test('has no note when all of them fit', async () => {
    storeWith(ddbMock, [ITEMS[0], ...many.slice(0, 50)]);

    const { found } = await look('search_spools');

    expect(found.spools).toHaveLength(50);
    expect(found).not.toHaveProperty('note');
  });
});

test('a history has every print of a spool, the latest first, and what they took together', async () => {
  const { found, spoolIds } = await look('get_spool_history', { spoolId: 'black' });

  expect(found).toEqual({
    spool: BLACK,
    remainingWeightG: 720,
    prints: 1,
    usedByPrintsG: 42,
    events: [
      { at: '2026-12-28 03:30', what: 'print', name: 'benchy.gcode', printer: 'MK3.9', slot: 2, outcome: 'finished', usedG: 42, leftG: 958 },
      { at: '2026-01-01 00:00', what: 'spool added', leftG: 1000 },
    ],
  });
  expect(spoolIds).toEqual(['black']);
});

describe('printers', () => {
  test('come with every slot, and no spools to show for a question about all of them', async () => {
    const { found, spoolIds } = await look('list_printers');

    expect(found.count).toBe(2);
    expect(found.printers[0]).toEqual({
      name: 'MK3.9',
      slotCount: 3,
      slots: [
        { slot: 1, spool: null },
        { slot: 2, spool: BLACK, colorHex: '#000000', remainingWeightG: 720, loadedAt: '2026-12-01 08:00' },
        { slot: 3, spool: null },
      ],
    });
    expect(spoolIds).toEqual([]);
  });

  test('can be asked for by name, with their spools to show', async () => {
    const { found, spoolIds } = await look('list_printers', { nameContains: 'mk3' });

    expect(found.count).toBe(1);
    expect(spoolIds).toEqual(['black']);
  });
});

describe('prints', () => {
  test('come latest first, with sums over all of them', async () => {
    const { found } = await look('list_prints');

    expect(found).toMatchObject({
      count: 2,
      countByOutcome: { cancelled: 1, finished: 1 },
      usedG: 58.3,
      usedGByMaterial: { PLA: 42, PETG: 10.3, ASA: 5, unknown: 1 },
    });
    expect(found.prints[0]).toEqual({
      name: 'clips.gcode',
      printer: 'MK3.9',
      outcome: 'cancelled',
      endedAt: '2026-12-29 12:00',
      used: [
        { slot: 1, spool: 'Polymaker Orange (PETG)', usedG: 10.3 },
        { slot: 3, spool: 'not chosen yet', usedG: 5 },
        { slot: 2, spool: 'a deleted spool', usedG: 1 },
      ],
    });
  });

  test('are on the day it was where the person is', async () => {
    const day = { from: '2026-12-27', to: '2026-12-27' };
    expect((await look('list_prints', day, { timeZone: 'America/New_York' })).found.prints).toMatchObject([{ name: 'benchy.gcode', endedAt: '2026-12-27 22:30' }]);
    expect((await look('list_prints', day)).found).toMatchObject({ count: 0, usedG: 0, prints: [] });
  });

  test.each([
    [{ needsSpoolOnly: true }, ['clips.gcode']],
    [{ nameContains: 'BENCH' }, ['benchy.gcode']],
    [{ printerNameContains: 'core' }, []],
    [{ from: '2026-12-29' }, ['clips.gcode']],
  ])('can be narrowed by %j', async (input, names) => {
    const { found } = await look('list_prints', input);
    expect(found.prints.map(({ name }: { name: string }) => name)).toEqual(names);
  });

  test('are listed up to 50, and counted beyond', async () => {
    const many = Array.from({ length: 60 }, (_, i) => print(`p${i}`, new Date(Date.UTC(2026, 11, 1, i)).toISOString()));
    storeWith(ddbMock, [...ITEMS.filter(({ SK }) => !SK.startsWith('PRINT#')), ...many]);

    const { found } = await look('list_prints');

    expect(found.prints).toHaveLength(50);
    expect(found).toMatchObject({ count: 60, usedG: 60 * 42, note: 'Only the latest 50 are listed. The totals are for all 60.' });
  });
});

describe('projects', () => {
  test('say in the list what is printed and whether the spools are enough', async () => {
    const { found, spoolIds } = await look('list_projects', { nameContains: 'lamp' });

    expect(found).toEqual({
      count: 1,
      projects: [
        {
          projectId: 'lamp',
          name: 'Desk lamp',
          lastChangedAt: '2026-07-02 00:00',
          prints: 4,
          printed: 1,
          filaments: [
            { filament: { color: 'black', colorHex: '#26272f', materialType: 'PLA' }, status: 'chosen spools are not enough', stillToPrintG: 900 },
            { filament: { color: 'orange', colorHex: '#e8621d', materialType: 'PETG' }, status: 'no spool chosen', stillToPrintG: 61.5 },
          ],
        },
      ],
    });
    expect(spoolIds).toEqual([]);
  });

  test('have on their own what is missing, their parts and files, and never a picture', async () => {
    const { found, spoolIds } = await look('get_project', { projectId: 'lamp' });

    expect(found.files).toEqual([{ name: 'lamp.bgcode', copies: 4, printed: 1 }]);
    expect(found.filaments[0]).toMatchObject({ missingG: 180, parts: ['Base'], chosenSpools: [{ spool: BLACK, remainingWeightG: 720 }] });
    expect(found.filaments[1]).not.toHaveProperty('missingG');
    expect(JSON.stringify(found)).not.toContain('data:image');
    expect(spoolIds).toEqual(['black']);
  });
});
