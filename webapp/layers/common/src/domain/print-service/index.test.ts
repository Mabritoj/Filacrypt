import { parseInput } from 'input-validation';
import { createFakeTable, type FakeTable } from '../../../test/fakeTable.js';
import { UsageService } from '../usage-service/index.js';
import { PrintService, assignmentSchema, printSchema, type Print, type PrintInput } from './index.js';

const WS = 'WORKSPACE#ws-1';
const MMU = { id: 'mmu', name: 'MK3.9', slotCount: 5, slotWord: 'slot' as const };
const START = '2026-12-28T10:00:00.000Z';
const END = '2026-12-28T12:30:00.000Z';
const BEFORE = '2026-12-28T09:00:00.000Z';
const DURING = '2026-12-28T11:00:00.000Z';
const AFTER = '2026-12-28T13:00:00.000Z';

let table: FakeTable;
let service: PrintService;

const spoolItem = (id: string, more: Record<string, unknown> = {}) => ({
  PK: WS, SK: `SPOOL#${id}`, type: 'SPOOL', id, workspaceId: 'ws-1', materialType: 'PLA', materialName: `${id} PLA`, filamentDiameterMm: 1.75,
  status: 'stored', netWeightG: 1000, remainingWeightG: 500, ...more,
});
const addedEvent = (id: string, remainingWeightG = 500) => ({
  PK: `SPOOL#${id}`, SK: 'EVENT#2026-12-01T00:00:00.000Z#added', type: 'USAGE_EVENT', id: 'added', spoolId: id, workspaceId: 'ws-1',
  remainingWeightG, loggedBy: 'user-1', occurredAt: '2026-12-01T00:00:00.000Z',
});
const left = (id: string) => table.item(WS, `SPOOL#${id}`)!.remainingWeightG;
const history = (id: string) => new UsageService({ table }).listUsageEvents(id);
const prints = (id: string) => history(id).then((events) => events.filter(({ printId }) => printId));

const input = (used: Record<string, unknown>[], more: Record<string, unknown> = {}): PrintInput =>
  parseInput(printSchema, { printId: 'print-1', printerId: 'mmu', name: 'Benchy.gcode', outcome: 'finished', startedAt: START, endedAt: END, used, ...more });
const record = (used: Record<string, unknown>[], inSlots: Record<number, string[]> = { 1: ['black'], 2: ['orange'] }, more = {}) =>
  service.recordPrint('ws-1', input(used, more), MMU, new Map(Object.entries(inSlots).map(([slot, ids]) => [Number(slot), ids])), 'user-1');
const charges = ({ parts }: Print, slot = 1) => parts.find((part) => part.slot === slot)!.charges;
const flags = async (used: Record<string, unknown>[], inSlots?: Record<number, string[]>, more?: object) => charges((await record(used, inSlots, more)).print)[0].flags;

beforeEach(() => {
  table = createFakeTable(spoolItem('black'), spoolItem('orange'), addedEvent('black'), addedEvent('orange'));
  service = new PrintService({ table });
});

describe('recording a print', () => {
  test('takes what each slot used off its spool and adds a row to its history', async () => {
    const { print, isNew } = await record([{ slot: 2, grams: 10.5 }, { slot: 1, grams: 42 }]);

    expect(isNew).toBe(true);
    expect(print).toEqual({
      id: 'print-1', workspaceId: 'ws-1', printerId: 'mmu', printerName: 'MK3.9', slotWord: 'slot', name: 'Benchy.gcode', outcome: 'finished',
      startedAt: START, endedAt: END, recordedBy: 'user-1', recordedAt: expect.any(String),
      parts: [
        { slot: 1, charges: [{ spoolId: 'black', usedWeightG: 42, subtractedWeightG: 42, flags: [] }] },
        { slot: 2, charges: [{ spoolId: 'orange', usedWeightG: 10.5, subtractedWeightG: 10.5, flags: [] }] },
      ],
    });
    expect([left('black'), left('orange')]).toEqual([458, 489.5]);
    expect(await prints('black')).toEqual([{
      id: 'print-1:1', spoolId: 'black', workspaceId: 'ws-1', remainingWeightG: 458, usedWeightG: 42, printId: 'print-1', printJobName: 'Benchy.gcode',
      outcome: 'finished', durationMin: 150, printerId: 'mmu', printerName: 'MK3.9', slotWord: 'slot', slot: 1, loggedBy: 'user-1', occurredAt: END,
    }]);
    expect(await service.listWaiting('ws-1')).toEqual([]);
  });

  test('sent twice counts once and answers the same', async () => {
    const first = await record([{ slot: 1, grams: 42 }]);
    const second = await record([{ slot: 1, grams: 99 }]);

    expect(second).toEqual({ print: first.print, isNew: false, changes: [] });
    expect(await service.getPrint('ws-1', 'print-1')).toEqual(first.print);
    expect(left('black')).toBe(458);
  });

  test('sent twice at the same moment counts once', async () => {
    table.beforeNextTransaction(() => record([{ slot: 1, grams: 42 }]));

    expect(await record([{ slot: 1, grams: 42 }])).toMatchObject({ isNew: false });

    expect(left('black')).toBe(458);
  });

  test('two prints ending together both count', async () => {
    table.beforeNextTransaction(() => record([{ slot: 1, grams: 100 }], undefined, { printId: 'print-2' }));

    await record([{ slot: 1, grams: 42 }]);

    expect(left('black')).toBe(358);
  });

  test('gives up when the weight keeps moving, saving nothing', async () => {
    const transactWrite = table.transactWrite.bind(table);
    let weight = 400;
    table.transactWrite = (operations) => {
      table.seed(spoolItem('black', { remainingWeightG: weight-- }));
      return transactWrite(operations);
    };

    await expect(record([{ slot: 1, grams: 42 }])).rejects.toThrow('Transaction cancelled');

    expect(await service.getPrint('ws-1', 'print-1')).toBeNull();
  });

  test('two slots with the same spool are taken off together', async () => {
    await record([{ slot: 1, grams: 40 }, { slot: 2, grams: 2 }], { 1: ['black'], 2: ['black'] });

    expect(left('black')).toBe(458);
    expect((await prints('black')).map(({ slot, remainingWeightG }) => [slot, remainingWeightG])).toEqual([[1, 460], [2, 458]]);
  });

  test('a slot that used nothing is left out', async () => {
    const { print } = await record([{ slot: 1, grams: 0 }, { slot: 2, lengthMm: 0 }]);

    expect(print.parts).toEqual([]);
    expect(await prints('black')).toEqual([]);
  });

  test('on a printer with one slot, the slot has no name', async () => {
    const { print } = await service.recordPrint('ws-1', input([{ slot: 1, grams: 1 }]), { ...MMU, slotCount: 1 }, new Map([[1, ['black']]]), 'user-1');

    expect(print).not.toHaveProperty('slotWord');
  });

  test('a spool the caller names wins, and has to exist', async () => {
    await record([{ slot: 1, grams: 42, spoolId: 'orange' }]);
    expect([left('black'), left('orange')]).toEqual([500, 458]);

    await expect(record([{ slot: 1, grams: 42, spoolId: 'gone' }], undefined, { printId: 'print-2' })).rejects.toMatchObject({ statusCode: 404 });
  });

  test.each(['failed', 'cancelled'])('a %s print takes off only what it used', async (outcome) => {
    await record([{ slot: 1, grams: 3.2 }], undefined, { outcome });

    expect(left('black')).toBe(496.8);
    expect(await prints('black')).toMatchObject([{ outcome, usedWeightG: 3.2 }]);
  });
});

describe('a length', () => {
  test.each([
    ['PLA without a density', {}, 42],
    ['the spool\'s own density', { densityGCm3: 1.5 }, 50.81],
    ['PETG without a density', { materialType: 'PETG' }, 43.02],
    ['a material without a usual density', { materialType: 'OBC' }, 42],
    ['2.85 mm filament', { filamentDiameterMm: 2.85 }, 111.39],
  ])('is weighed by %s', async (_what, spool, grams) => {
    table.seed(spoolItem('black', spool));

    const { print } = await record([{ slot: 1, lengthMm: 14_082 }]);

    expect(charges(print)[0]).toMatchObject({ usedWeightG: grams, lengthMm: 14_082 });
    expect(left('black')).toBeCloseTo(500 - grams, 2);
  });
});

describe('what to check about a print', () => {
  test('one that ended before the spool was weighed subtracts nothing', async () => {
    table.seed(spoolItem('black', { weighedAt: AFTER }));

    const { print } = await record([{ slot: 1, grams: 42 }]);

    expect(charges(print)).toEqual([{ spoolId: 'black', usedWeightG: 42, subtractedWeightG: 0, flags: ['already_weighed'] }]);
    expect(left('black')).toBe(500);
  });

  test('one that was running when the spool was weighed is subtracted in full and flagged', async () => {
    table.seed(spoolItem('black', { weighedAt: DURING }));

    expect(await flags([{ slot: 1, grams: 42 }])).toEqual(['weighed_during_print']);
    expect(left('black')).toBe(458);
  });

  test('a spool weighed before the print is nothing special', async () => {
    table.seed(spoolItem('black', { weighedAt: BEFORE }));

    expect(await flags([{ slot: 1, grams: 42 }])).toEqual([]);
  });

  test('weighing the spool while the print is being saved counts', async () => {
    table.beforeNextTransaction(() => table.seed(spoolItem('black', { weighedAt: AFTER })));

    expect(await flags([{ slot: 1, grams: 42 }])).toEqual(['already_weighed']);
    expect(left('black')).toBe(500);
  });

  test('the weight stops at zero', async () => {
    expect(await flags([{ slot: 1, grams: 600 }])).toEqual(['ran_out']);
    expect(left('black')).toBe(0);
    expect((await prints('black'))[0]).toMatchObject({ remainingWeightG: 0, usedWeightG: 600, flags: ['ran_out'] });
  });

  test('a spool changed during the print: the first one is charged', async () => {
    expect(await flags([{ slot: 1, grams: 42 }], { 1: ['black', 'orange'] })).toEqual(['spool_changed']);
    expect([left('black'), left('orange')]).toEqual([458, 500]);
  });

  test('a printer restart', async () => {
    expect(await flags([{ slot: 1, grams: 42 }], undefined, { restarted: true })).toEqual(['restarted']);
  });

  test('says in the history which other material it was', async () => {
    await record([{ slot: 1, grams: 1, materialType: 'PETG' }, { slot: 2, grams: 1, materialType: 'PLA' }]);

    expect(await prints('black')).toMatchObject([{ flags: ['other_material'], reportedMaterial: 'PETG' }]);
    expect((await prints('orange'))[0]).not.toHaveProperty('reportedMaterial');
  });

  test.each([['PETG', ['other_material']], ['petg ', ['other_material']], ['PLA', []], ['pla', []], ['PLA Silk', []], ['Generic', []]])(
    'a printer that says %j over a PLA spool', async (materialType, expected) => {
      expect(await flags([{ slot: 1, grams: 42, materialType }])).toEqual(expected);
    },
  );
});

describe('needs a spool', () => {
  const waiting = { printId: 'print-1', slot: 3, printerId: 'mmu', printerName: 'MK3.9', slotWord: 'slot', name: 'Benchy.gcode', outcome: 'finished', endedAt: END };

  test('a slot nobody loaded waits, while the others count', async () => {
    const { print } = await record([{ slot: 1, grams: 5 }, { slot: 3, grams: 42, materialType: 'PETG' }]);

    expect(charges(print, 3)).toEqual([{ spoolId: null, usedWeightG: 42, subtractedWeightG: 0, flags: [] }]);
    expect(await service.listWaiting('ws-1')).toEqual([{ ...waiting, materialType: 'PETG', usedWeightG: 42 }]);
    expect(left('black')).toBe(495);
  });

  test('a slot whose spool was deleted waits, also if another came after it', async () => {
    await record([{ slot: 3, grams: 42 }], { 3: ['deleted', 'orange'] });

    expect(await service.listWaiting('ws-1')).toHaveLength(1);
    expect(left('orange')).toBe(500);
  });

  test('the latest print comes first', async () => {
    await record([{ slot: 3, grams: 1 }, { slot: 4, grams: 1 }]);
    await record([{ slot: 3, grams: 1 }], undefined, { printId: 'print-0', endedAt: AFTER });

    expect((await service.listWaiting('ws-1')).map(({ printId, slot }) => `${printId}/${slot}`)).toEqual(['print-0/3', 'print-1/3', 'print-1/4']);
  });

  test('every print can be listed, the latest first, and only of its own workspace', async () => {
    await record([{ slot: 1, grams: 1 }]);
    await record([{ slot: 1, grams: 1 }], undefined, { printId: 'print-0', endedAt: AFTER });

    expect((await service.listPrints('ws-1')).map(({ id }) => id)).toEqual(['print-0', 'print-1']);
    expect((await service.listPrints('ws-1'))[1]).toEqual(await service.getPrint('ws-1', 'print-1'));
    expect(await service.listPrints('ws-2')).toEqual([]);
  });

  test('choosing its spool takes the grams off, adds the row and clears it', async () => {
    await record([{ slot: 3, grams: 42 }]);

    const { print } = await service.assignSpool('ws-1', 'print-1', 3, { spoolId: 'black' });

    expect(charges(print, 3)).toEqual([{ spoolId: 'black', usedWeightG: 42, subtractedWeightG: 42, flags: [] }]);
    expect(print).not.toHaveProperty('version');
    expect(left('black')).toBe(458);
    expect(await prints('black')).toMatchObject([{ slot: 3, usedWeightG: 42, remainingWeightG: 458 }]);
    expect(await service.listWaiting('ws-1')).toEqual([]);
  });

  test('a length is weighed again as the chosen spool', async () => {
    table.seed(spoolItem('black', { densityGCm3: 1.5 }));
    await record([{ slot: 3, lengthMm: 14_082 }]);
    expect(await service.listWaiting('ws-1')).toMatchObject([{ usedWeightG: 42 }]);

    await service.assignSpool('ws-1', 'print-1', 3, { spoolId: 'black' });

    expect(left('black')).toBe(449.19);
  });

  test('choosing the same spool twice subtracts once; another one after that is refused', async () => {
    await record([{ slot: 3, grams: 42 }]);
    const first = await service.assignSpool('ws-1', 'print-1', 3, { spoolId: 'black' });
    expect(first.changes).toEqual([{ spoolId: 'black', name: 'black PLA', fromG: 500, toG: 458 }]);

    expect(await service.assignSpool('ws-1', 'print-1', 3, { spoolId: 'black' })).toEqual({ print: first.print, changes: [] });
    await expect(service.assignSpool('ws-1', 'print-1', 3, { spoolId: 'orange' })).rejects.toMatchObject({ statusCode: 409, code: 'PRINT_CHANGED' });
    expect([left('black'), left('orange')]).toEqual([458, 500]);
  });

  test('two people choosing different spools at once: the first one stands', async () => {
    await record([{ slot: 3, grams: 42 }]);
    table.beforeNextTransaction(() => service.assignSpool('ws-1', 'print-1', 3, { spoolId: 'orange' }));

    await expect(service.assignSpool('ws-1', 'print-1', 3, { spoolId: 'black' })).rejects.toMatchObject({ code: 'PRINT_CHANGED' });

    expect([left('black'), left('orange')]).toEqual([500, 458]);
  });

  test('a spool, print or slot that does not exist is a 404', async () => {
    await record([{ slot: 3, grams: 42 }]);

    await expect(service.assignSpool('ws-1', 'print-1', 3, { spoolId: 'gone' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.assignSpool('ws-1', 'print-9', 3, { spoolId: 'black' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.assignSpool('ws-1', 'print-1', 4, { spoolId: 'black' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.assignSpool('ws-2', 'print-1', 3, { spoolId: 'black' })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('moving to another spool', () => {
  const move = async (more: { spoolId?: string; fromSpoolId?: string; keepWeightG?: number } = {}) =>
    (await service.assignSpool('ws-1', 'print-1', 1, { spoolId: 'orange', fromSpoolId: 'black', ...more })).print;

  test('gives the grams back to one and takes them from the other', async () => {
    await record([{ slot: 1, grams: 42 }]);

    const print = await move();

    expect(charges(print)).toEqual([{ spoolId: 'orange', usedWeightG: 42, subtractedWeightG: 42, flags: [] }]);
    expect([left('black'), left('orange')]).toEqual([500, 458]);
    expect(await prints('black')).toEqual([]);
    expect(await prints('orange')).toMatchObject([{ printId: 'print-1', usedWeightG: 42, remainingWeightG: 458 }]);
  });

  test('there and back leaves everything as it was', async () => {
    const { print } = await record([{ slot: 1, grams: 42 }]);
    await move();

    expect(await move({ spoolId: 'black', fromSpoolId: 'orange' })).toEqual(print);
    expect([left('black'), left('orange')]).toEqual([458, 500]);
  });

  test('asked twice moves once', async () => {
    await record([{ slot: 1, grams: 42 }]);

    expect(await move()).toEqual(await move());

    expect([left('black'), left('orange')]).toEqual([500, 458]);
  });

  test('part of it, for a spool that was changed halfway', async () => {
    await record([{ slot: 1, grams: 42 }], { 1: ['black', 'orange'] });

    const print = await move({ keepWeightG: 30 });

    expect(charges(print)).toEqual([
      { spoolId: 'black', usedWeightG: 30, subtractedWeightG: 30, flags: [] },
      { spoolId: 'orange', usedWeightG: 12, subtractedWeightG: 12, flags: [] },
    ]);
    expect([left('black'), left('orange')]).toEqual([470, 488]);
    expect(await move({ keepWeightG: 30 })).toEqual(print);
    expect([left('black'), left('orange')]).toEqual([470, 488]);

    // The rest can follow, and joins what is there.
    expect(charges(await move())).toEqual([{ spoolId: 'orange', usedWeightG: 42, subtractedWeightG: 42, flags: [] }]);
    expect([left('black'), left('orange')]).toEqual([500, 458]);
  });

  test('part of a length splits the length too', async () => {
    await record([{ slot: 1, lengthMm: 14_082 }]);

    const [kept, moved] = charges(await move({ keepWeightG: 21 }));

    expect(kept.lengthMm! + moved.lengthMm!).toBeCloseTo(14_082);
    expect(moved.usedWeightG).toBeCloseTo(21, 1);
  });

  test('a spool that ran out gets back only what was taken', async () => {
    await record([{ slot: 1, grams: 600 }]);

    const print = await move({ keepWeightG: 500 });
    expect(charges(print)[0]).toEqual({ spoolId: 'black', usedWeightG: 500, subtractedWeightG: 500, flags: [] });
    expect([left('black'), left('orange')]).toEqual([0, 400]);

    await move();
    expect(left('black')).toBe(500);
  });

  test('a spool weighed since keeps its weight, on either side', async () => {
    await record([{ slot: 1, grams: 42 }]);
    table.seed(spoolItem('black', { remainingWeightG: 450, weighedAt: AFTER }), spoolItem('orange', { weighedAt: AFTER }));

    expect(charges(await move())[0].flags).toEqual(['already_weighed']);

    expect([left('black'), left('orange')]).toEqual([450, 500]);
  });

  test('a spool that was empty is back in stock when it gets grams back', async () => {
    await record([{ slot: 1, grams: 500 }]);
    table.seed(spoolItem('black', { remainingWeightG: 0, status: 'empty' }));

    await move();

    expect(table.item(WS, 'SPOOL#black')).toMatchObject({ status: 'stored', remainingWeightG: 500 });
  });

  test('works after the first spool was deleted', async () => {
    await record([{ slot: 1, grams: 42 }]);
    await table.delete({ Key: { PK: WS, SK: 'SPOOL#black' } });

    await move();

    expect(left('orange')).toBe(458);
    expect(table.item(WS, 'SPOOL#black')).toBeUndefined();
  });

  test('starts over when a weight moves meanwhile', async () => {
    await record([{ slot: 1, grams: 42 }]);
    table.beforeNextTransaction(() => record([{ slot: 2, grams: 8 }], undefined, { printId: 'print-2' }));

    await move();

    expect([left('black'), left('orange')]).toEqual([500, 450]);
  });
});

describe('input', () => {
  const body = { printId: 'p', printerId: 'mmu', name: ' Benchy ', outcome: 'finished', startedAt: '2026-12-28T11:00:00+01:00', endedAt: END, used: [] };

  test('trims the name and puts times in UTC', () => {
    expect(parseInput(printSchema, body)).toMatchObject({ name: 'Benchy', startedAt: START });
  });

  test.each([
    ['no outcome', { outcome: undefined }, 'outcome is required'],
    ['another outcome', { outcome: 'paused' }, 'outcome must be one of: finished, failed, cancelled, unknown'],
    ['an end before the start', { endedAt: BEFORE }, "endedAt can't be before startedAt"],
    ['an end that is no moment', { endedAt: 'today' }, 'endedAt must be a date and time, such as 2026-12-28T17:02:11Z'],
    ['an end in the far future', { endedAt: '2099-01-01T00:00:00Z' }, 'endedAt must be between the year 2000 and a year from now'],
    ['neither grams nor a length', { used: [{ slot: 1 }] }, 'used.0 needs either grams or lengthMm'],
    ['both grams and a length', { used: [{ slot: 1, grams: 1, lengthMm: 1 }] }, 'used.0 needs either grams or lengthMm'],
    ['a slot twice', { used: [{ slot: 1, grams: 1 }, { slot: 1, grams: 1 }] }, 'used names a slot more than once'],
    ['slot 21', { used: [{ slot: 21, grams: 1 }] }, 'used.0.slot can be at most 20'],
    ['less than nothing', { used: [{ slot: 1, grams: -1 }] }, 'used.0.grams must be at least 0'],
    ['an ID with a #', { printId: 'a#b' }, "printId isn't in the right format"],
    ['an unknown field', { user: 'x' }, "user isn't a known field"],
  ])('%s is a 400', (_what, change, message) => {
    expect(() => parseInput(printSchema, { ...body, ...change })).toThrow(expect.objectContaining({ statusCode: 400, message }));
  });

  test('a move needs a spool, and keeps at least nothing', () => {
    expect(parseInput(assignmentSchema, { spoolId: 'a', fromSpoolId: 'b', keepWeightG: 3 })).toEqual({ spoolId: 'a', fromSpoolId: 'b', keepWeightG: 3 });
    expect(() => parseInput(assignmentSchema, { keepWeightG: -1 })).toThrow('spoolId is required; keepWeightG must be at least 0');
    expect(() => parseInput(assignmentSchema, { spoolId: 'a', fromSpoolId: 'a' })).toThrow('spoolId must be another spool than the one it is on');
  });
});
