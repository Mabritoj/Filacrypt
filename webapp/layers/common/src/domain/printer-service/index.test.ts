import { parseInput } from 'input-validation';
import { createFakeTable, type FakeTable } from '../../../test/fakeTable.js';
import { PrinterService, loadSchema, printerSchema, printerUpdateSchema, slotNumberSchema } from './index.js';

const WS = 'WORKSPACE#ws-1';
let table: FakeTable;
let service: PrinterService;
let core: string;
let mmu: string;

const spoolItem = (id: string, more: Record<string, unknown> = {}) => ({
  PK: WS, SK: `SPOOL#${id}`, type: 'SPOOL', id, workspaceId: 'ws-1', brand: 'Prusament', materialName: 'Galaxy Black',
  status: 'stored', remainingWeightG: 800, storageLocation: 'Shelf B', updatedAt: '2026-01-01T00:00:00.000Z', ...more,
});
const spool = (id: string) => table.item(WS, `SPOOL#${id}`)!;
const loads = () => table.items().filter(({ type }) => type === 'LOAD');
const load = async (printerId: string, slot: number, spoolId: string, expectedSpoolId?: string | null) =>
  (await service.loadSpool('ws-1', printerId, slot, { spoolId, expectedSpoolId }, 'user-1')).loaded;
/** What each slot holds, as "printer/slot": spool. */
const contents = async () =>
  Object.fromEntries((await service.listPrinters('ws-1')).flatMap(({ name, slots }) => slots.map(({ slot, spoolId }) => [`${name}/${slot}`, spoolId])));

/** The slot, the spool and the open load record must always say the same. */
async function expectConsistent() {
  const items = table.items();
  const slots = items.filter(({ type }) => type === 'SLOT').map((s) => `${s.spoolId} in ${s.printerId}/${s.slot} since ${s.loadedAt}`);
  const open = loads().filter(({ unloadedAt }) => !unloadedAt).map((l) => `${l.spoolId} in ${l.printerId}/${l.slot} since ${l.loadedAt}`);
  expect(open.sort()).toEqual(slots.sort());
  const bySpool = items.filter((i) => i.type === 'SPOOL' && i.loadedInPrinterId).map((s) => `${s.id} in ${s.loadedInPrinterId}/${s.loadedInSlot}`);
  expect(bySpool.sort()).toEqual(slots.map((s) => s.split(' since')[0]).sort());
}

/** Every timestamp is a second after the one before, so no two loads share a moment. */
beforeEach(async () => {
  let seconds = 0;
  jest.spyOn(Date.prototype, 'toISOString').mockImplementation(() => new Intl.DateTimeFormat('sv-SE', {
    dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC',
  }).format(Date.UTC(2026, 11, 28, 10, 0, seconds++)).replace(' ', 'T') + '.000Z');

  table = createFakeTable(spoolItem('black'), spoolItem('orange'), spoolItem('clear', { remainingWeightG: 0 }));
  service = new PrinterService({ table });
  core = (await service.createPrinter('ws-1', { name: 'CORE One', slotCount: 1, slotWord: 'slot' })).id;
  mmu = (await service.createPrinter('ws-1', { name: 'MK3.9', slotCount: 5, slotWord: 'slot' })).id;
});
afterEach(async () => {
  await expectConsistent();
  jest.restoreAllMocks();
});

describe('printers', () => {
  test('are listed oldest first, with what is loaded in them and no table keys', async () => {
    await load(mmu, 3, 'black');

    const printers = await service.listPrinters('ws-1');

    expect(printers.map(({ name }) => name)).toEqual(['CORE One', 'MK3.9']);
    expect(printers[1]).toEqual({
      id: mmu, workspaceId: 'ws-1', name: 'MK3.9', slotCount: 5, slotWord: 'slot',
      createdAt: expect.any(String), updatedAt: expect.any(String),
      slots: [{ slot: 3, spoolId: 'black', loadedAt: expect.any(String), loadedBy: 'user-1' }],
    });
  });

  test("another workspace's printers are not found", async () => {
    expect(await service.listPrinters('ws-2')).toEqual([]);
    await expect(service.updatePrinter('ws-2', core, { name: 'Mine' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.deletePrinter('ws-2', core)).rejects.toMatchObject({ statusCode: 404 });
  });

  test('can be renamed and given more slots, keeping what is loaded', async () => {
    await load(core, 1, 'black');

    const printer = await service.updatePrinter('ws-1', core, { name: 'CORE One L', slotCount: 8, slotWord: 'tool' });

    expect(printer).toMatchObject({ name: 'CORE One L', slotCount: 8, slotWord: 'tool', slots: [{ slot: 1, spoolId: 'black' }] });
    expect((await service.listPrinters('ws-1'))[0]).toEqual(printer);
  });

  test('stay as they are when nothing changes', async () => {
    const [before] = await service.listPrinters('ws-1');
    expect(await service.updatePrinter('ws-1', core, {})).toEqual(before);
  });

  test("can't lose a slot with a spool in it", async () => {
    await load(mmu, 4, 'black');
    await load(mmu, 5, 'orange');

    await expect(service.updatePrinter('ws-1', mmu, { slotCount: 3 })).rejects.toMatchObject({
      statusCode: 409, code: 'SLOTS_IN_USE', message: 'Unload slots 4 and 5 before removing them.',
    });
    await expect(service.updatePrinter('ws-1', mmu, { slotCount: 4 })).rejects.toMatchObject({ message: 'Unload slot 5 before removing it.' });
    expect((await service.updatePrinter('ws-1', mmu, { slotCount: 5, name: 'MMU' })).slotCount).toBe(5);
  });

  test("can't lose a slot that is being loaded at that moment", async () => {
    table.beforeNextTransaction(() => load(mmu, 5, 'black'));
    await expect(service.updatePrinter('ws-1', mmu, { slotCount: 4 })).rejects.toMatchObject({ statusCode: 409, code: 'SLOT_CHANGED' });
    expect(await contents()).toEqual({ 'MK3.9/5': 'black' });
  });
});

describe('removing a printer', () => {
  test('unloads its spools with their weight and location, and leaves nothing of the printer', async () => {
    await load(mmu, 1, 'black');
    await load(mmu, 3, 'orange');

    await service.deletePrinter('ws-1', mmu);

    expect(spool('black')).toMatchObject({ status: 'stored', remainingWeightG: 800, storageLocation: 'Shelf B' });
    expect(spool('orange')).not.toHaveProperty('loadedInPrinterId');
    expect(table.items().filter(({ SK }) => String(SK).includes(mmu))).toEqual([]);
  });

  test('leaves the spools in other printers alone', async () => {
    await load(core, 1, 'black');
    await service.deletePrinter('ws-1', mmu);
    expect(await contents()).toEqual({ 'CORE One/1': 'black' });
  });

  test('is refused when a slot is loaded at that moment', async () => {
    table.beforeNextTransaction(() => load(mmu, 2, 'black'));
    await expect(service.deletePrinter('ws-1', mmu)).rejects.toMatchObject({ code: 'SLOT_CHANGED' });
    expect(await contents()).toEqual({ 'MK3.9/2': 'black' });
  });
});

describe('loading', () => {
  test('puts the spool in the slot, marks it in use and starts a load record', async () => {
    const loaded = await load(mmu, 2, 'black');

    expect(loaded).toEqual({ slot: 2, spoolId: 'black', loadedAt: expect.any(String), loadedBy: 'user-1' });
    expect(spool('black')).toMatchObject({ status: 'in_use', loadedInPrinterId: mmu, loadedInSlot: 2, remainingWeightG: 800, storageLocation: 'Shelf B' });
    expect(loads()).toMatchObject([{ printerId: mmu, slot: 2, spoolId: 'black', loadedAt: loaded.loadedAt }]);
  });

  test('unloads the spool that was in the slot', async () => {
    await load(mmu, 2, 'black');
    await load(mmu, 2, 'orange');

    expect(await contents()).toEqual({ 'MK3.9/2': 'orange' });
    expect(spool('black').status).toBe('stored');
    expect(loads().map(({ spoolId, unloadedAt }) => [spoolId, Boolean(unloadedAt)])).toEqual([['black', true], ['orange', false]]);
  });

  test('moves a spool that is in another slot, also when that frees two', async () => {
    await load(core, 1, 'black');
    await load(mmu, 1, 'orange');
    await load(mmu, 1, 'black');

    expect(await contents()).toEqual({ 'MK3.9/1': 'black' });
    expect(spool('orange').status).toBe('stored');
  });

  test('the same spool again changes nothing', async () => {
    const first = await load(mmu, 2, 'black');
    expect(await load(mmu, 2, 'black')).toEqual(first);
    expect(loads()).toHaveLength(1);
  });

  test('says so when the slot no longer holds what the person saw', async () => {
    await load(mmu, 2, 'black');
    await expect(load(mmu, 2, 'orange', null)).rejects.toMatchObject({ statusCode: 409, code: 'SLOT_CHANGED' });
    await expect(load(mmu, 2, 'orange', 'clear')).rejects.toMatchObject({ code: 'SLOT_CHANGED' });
    await load(mmu, 2, 'orange', 'black');
    await load(mmu, 3, 'black', null);
    expect(await contents()).toEqual({ 'MK3.9/2': 'orange', 'MK3.9/3': 'black' });
  });

  test.each([
    ['the slot', () => load(mmu, 2, 'orange')],
    ['the spool', () => load(core, 1, 'black')],
    ['the printer', () => service.deletePrinter('ws-1', mmu)],
    ['the slot count', () => service.updatePrinter('ws-1', mmu, { slotCount: 1 })],
  ])('loses to someone who changes %s at the same moment, and changes nothing', async (_what, change) => {
    let after: unknown;
    table.beforeNextTransaction(async () => {
      await change();
      after = table.items();
    });

    await expect(load(mmu, 2, 'black')).rejects.toMatchObject({ statusCode: 409, code: 'SLOT_CHANGED' });
    expect(table.items()).toEqual(after);
  });

  test('needs a printer, a slot and a spool that exist', async () => {
    await expect(load('nope', 1, 'black')).rejects.toMatchObject({ statusCode: 404, message: 'Printer not found' });
    await expect(load(mmu, 6, 'black')).rejects.toMatchObject({ statusCode: 404, message: 'This printer has no slot 6' });
    await expect(load(mmu, 1, 'nope')).rejects.toMatchObject({ statusCode: 404, message: 'Spool not found' });
  });

  test('takes a spool with a printer noted by hand from before printers existed', async () => {
    table.seed(spoolItem('old', { loadedInPrinterId: 'printer-bench-02' }));
    await load(mmu, 1, 'old');
    expect(spool('old')).toMatchObject({ loadedInPrinterId: mmu, loadedInSlot: 1 });
  });
});

test('every change to a slot answers with the spools it moved', async () => {
  const loadInput = (spoolId: string) => service.loadSpool('ws-1', mmu, 1, { spoolId }, 'user-1');
  const read = (tag: string, spoolId?: string) => service.loadByTag('ws-1', mmu, 1, tag, spoolId, 'connection:1');

  expect((await loadInput('black')).movedSpoolIds).toEqual(['black']);
  expect((await loadInput('black')).movedSpoolIds).toEqual([]);
  expect((await loadInput('orange')).movedSpoolIds).toEqual(['orange', 'black']);
  expect((await read('tag-1', 'clear')).movedSpoolIds).toEqual(['clear', 'orange']);
  expect((await read('tag-1', 'clear')).movedSpoolIds).toEqual([]);
  expect((await read('tag-2')).movedSpoolIds).toEqual(['clear']);
  expect(await service.unloadSlot('ws-1', mmu, 1)).toEqual([]);
  await loadInput('black');
  expect(await service.unloadSlot('ws-1', mmu, 1)).toEqual(['black']);
  await loadInput('black');
  expect(await service.deletePrinter('ws-1', mmu)).toEqual(['black']);
});

describe('unloading', () => {
  test('empties the slot, keeping the spool where it is stored', async () => {
    await load(mmu, 2, 'black');
    await service.unloadSlot('ws-1', mmu, 2, 'black');

    expect(await contents()).toEqual({});
    expect(spool('black')).toMatchObject({ status: 'stored', storageLocation: 'Shelf B' });
    expect(spool('black')).not.toHaveProperty('loadedInSlot');
  });

  test('marks a spool with nothing left as empty', async () => {
    await load(mmu, 2, 'clear');
    await service.unloadSlot('ws-1', mmu, 2);
    expect(spool('clear').status).toBe('empty');
  });

  test('leaves a status someone chose while it was loaded', async () => {
    await load(mmu, 2, 'black');
    table.seed({ ...spool('black'), status: 'archived' });
    await service.unloadSlot('ws-1', mmu, 2);
    expect(spool('black').status).toBe('archived');
  });

  test('an empty slot is fine, a different spool is not', async () => {
    await service.unloadSlot('ws-1', mmu, 2);
    await load(mmu, 2, 'orange');
    await expect(service.unloadSlot('ws-1', mmu, 2, 'black')).rejects.toMatchObject({ code: 'SLOT_CHANGED' });
    await expect(service.unloadSlot('ws-1', mmu, 9)).rejects.toMatchObject({ statusCode: 404 });
  });

  test('by spool finds its slot, or clears an old note', async () => {
    await load(mmu, 2, 'black');
    await service.unloadSpool('ws-1', 'black');
    expect(await contents()).toEqual({});

    table.seed(spoolItem('old', { loadedInPrinterId: 'printer-bench-02' }));
    await service.unloadSpool('ws-1', 'old');
    expect(spool('old')).not.toHaveProperty('loadedInPrinterId');
    await service.unloadSpool('ws-1', 'nope');
  });
});

test('a slot lists the spools that were in it before, most recent first and each once', async () => {
  for (const id of ['black', 'orange', 'black', 'clear', 'orange']) await load(mmu, 1, id);
  await load(mmu, 2, 'black');

  expect(await service.getSlot('ws-1', mmu, 1)).toEqual({
    loaded: expect.objectContaining({ spoolId: 'orange' }),
    recentSpoolIds: ['clear', 'black'],
  });
  expect(await service.getSlot('ws-1', mmu, 4)).toEqual({ loaded: null, recentSpoolIds: [] });
});

describe('input', () => {
  test.each([
    [{ name: ' ', slotCount: 17 }, "name can't be blank; slotCount can be at most 16; slotWord is required"],
    [{ name: 'x'.repeat(81), slotCount: 0, slotWord: 'bay' }, 'name can be at most 80 characters; slotCount must be at least 1; slotWord must be one of: slot, tool'],
    [{ name: 'A', slotCount: 1, slotWord: 'slot', id: 'x' }, "id isn't a known field"],
  ])('a printer: %j', (body, message) => {
    expect(() => parseInput(printerSchema, body)).toThrow(expect.objectContaining({ statusCode: 400, message }));
  });

  test('a change may leave fields out, but not clear them', () => {
    expect(parseInput(printerUpdateSchema, { slotCount: 5 })).toEqual({ slotCount: 5 });
    expect(() => parseInput(printerUpdateSchema, { name: null })).toThrow('name must be text');
  });

  test('a load: the spool, and what the slot should hold', () => {
    expect(parseInput(loadSchema, { spoolId: 'a', expectedSpoolId: null })).toEqual({ spoolId: 'a', expectedSpoolId: null });
    expect(() => parseInput(loadSchema, { spoolId: 'a#b' })).toThrow("spoolId isn't in the right format");
  });

  test.each(['0', '17', '1.5', 'x', '', '-1', '001'])('slot %j is refused', (value) => {
    expect(() => parseInput(slotNumberSchema, value)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

describe('spoolsInSlot', () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 28, 12, minutes)).getTime();
  /** Puts load records in slot 3 straight into the table: [spool, loaded at, unloaded at], in minutes past noon. */
  const loaded = (...records: [string, number, number?][]) =>
    table.seed(...records.map(([spoolId, from, to]) => ({
      PK: WS, SK: `LOAD#p1#03#${iso(from)}`, type: 'PAST_LOAD', spoolId, loadedAt: iso(from), ...(to === undefined ? {} : { unloadedAt: iso(to) }),
    })));
  const iso = (minutes: number) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC' }).format(at(minutes)).replace(' ', 'T') + '.000Z';
  const during = (from: number, to: number, slot = 3) => service.spoolsInSlot('ws-1', 'p1', slot, iso(from), iso(to));

  test('the spool that was there, not the one that is there now', async () => {
    loaded(['black', 0, 30], ['orange', 40]);

    expect(await during(10, 20)).toEqual(['black']);
    expect(await during(45, 50)).toEqual(['orange']);
  });

  test('both spools when it was changed meanwhile, in order', async () => {
    loaded(['black', 0, 30], ['orange', 31]);

    expect(await during(10, 40)).toEqual(['black', 'orange']);
  });

  test('one spool that was taken out and put back is one spool', async () => {
    loaded(['black', 0, 30], ['black', 31]);

    expect(await during(10, 40)).toEqual(['black']);
  });

  test('in an empty slot, the first one loaded before the end', async () => {
    loaded(['black', 0, 5], ['orange', 20]);

    expect(await during(10, 40)).toEqual(['orange']);
    expect(await during(10, 15)).toEqual([]);
  });

  test('nothing for another slot', async () => {
    loaded(['black', 0]);

    expect(await during(10, 40, 4)).toEqual([]);
  });
});
