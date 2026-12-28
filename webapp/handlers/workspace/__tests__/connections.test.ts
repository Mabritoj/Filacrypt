/** What connections do, from request to stored items, over an in-memory table. */
import { createFakeTable, type FakeTable } from '../../../layers/common/test/fakeTable.js';
import { jsonBody, workspaceEvent } from './helpers.js';

let mockTable: FakeTable;
// The handler makes its services once, so they get a table that passes every call on to this test's.
jest.mock('data-layer', () => ({
  ...jest.requireActual('data-layer'),
  getMainTable: () => new Proxy({}, { get: (_target, method: keyof FakeTable) => (...args: never[]) => (mockTable[method] as (...args: never[]) => unknown)(...args) }),
}));

import { handler } from '../index.js';

let id: string;
const send = async (caller: object, method: string, path: string, pathParameters: Record<string, string>, body?: unknown) => {
  const result = await handler(workspaceEvent(method, `/workspaces/ws-1${path}`, { pathParameters: { workspaceId: 'ws-1', ...pathParameters }, body, ...caller }));
  return { status: result.statusCode, body: result.body ? jsonBody(result) : undefined };
};
const person = (method: string, path: string, pathParameters: Record<string, string> = {}, body?: unknown) => send({}, method, path, pathParameters, body);
const plugin = (method: string, path: string, pathParameters: Record<string, string> = {}, body?: unknown) => send({ connection: id }, method, path, pathParameters, body);

const report = () => plugin('PUT', `/connections/${id}/printers`, { connectionId: id }, { printers: [{ id: 'theirs', name: 'Shed MK3.9', slotCount: 5, slotWord: 'slot' }] });
const match = (printerId: string | null) => person('PATCH', `/connections/${id}`, { connectionId: id }, { printers: [{ id: 'theirs', printerId }] });
const print = (used: object[] = [{ slot: 1, grams: 42 }], more: object = {}) =>
  plugin('POST', '/prints', {}, { printId: 'print-1', printerId: 'theirs', name: 'Benchy', outcome: 'finished', startedAt: '2026-12-28T10:00:00Z', endedAt: '2026-12-28T12:00:00Z', used, ...more });
const readTag = (tagInstanceUuid: string, slot = '1') => plugin('PUT', `/printers/theirs/slots/${slot}`, { printerId: 'theirs', slot }, { tagInstanceUuid });
const loadByHand = (spoolId: string) => person('PUT', '/printers/mmu/slots/1', { printerId: 'mmu', slot: '1' }, { spoolId });
const waiting = async () => (await person('GET', '/prints/needs-spool')).body.waiting;
const inSlot = () => mockTable.item('WORKSPACE#ws-1', 'SLOT#mmu#01')?.spoolId;
const left = (spoolId: string) => mockTable.item('WORKSPACE#ws-1', `SPOOL#${spoolId}`)!.remainingWeightG;

beforeEach(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockTable = createFakeTable(
    { PK: 'WORKSPACE#ws-1', SK: 'PRINTER#mmu', type: 'PRINTER', id: 'mmu', name: 'MK3.9', slotCount: 5, slotWord: 'slot', createdAt: '2026-12-01T00:00:00.000Z' },
    { PK: 'WORKSPACE#ws-1', SK: 'LOAD#mmu#01#2026-12-28T08:00:00.000Z', type: 'LOAD', spoolId: 'black' },
    ...[['black'], ['tagged', 'uuid-1'], ['twin-a', 'uuid-2'], ['twin-b', 'uuid-2']].map(([spoolId, instanceUuid]) => ({
      ...{ PK: 'WORKSPACE#ws-1', SK: `SPOOL#${spoolId}`, type: 'SPOOL', id: spoolId, materialType: 'PLA', status: 'stored', netWeightG: 1000, remainingWeightG: 500 },
      ...(instanceUuid ? { instanceUuid } : {}),
    })),
  );
  id = (await person('POST', '/connections', {}, { name: 'Workshop' })).body.connection.id;
});
afterEach(() => jest.restoreAllMocks());

test('a new connection shows its key once', async () => {
  const created = await person('POST', '/connections', {}, { name: 'Garage' });

  expect(created).toEqual({ status: 201, body: { connection: expect.objectContaining({ name: 'Garage', createdBy: 'user-1', printers: [] }), key: expect.stringMatching(/^filacrypt_/) } });
  const list = await person('GET', '/connections');
  expect(list.body.connections).toHaveLength(2);
  expect(JSON.stringify(list)).not.toMatch(/filacrypt_|secret/i);
});

test('a print from a matched printer is charged like any other, and says who reported it', async () => {
  expect(await report()).toMatchObject({ status: 200, body: { printers: [{ id: 'theirs', status: 'waiting' }] } });
  expect(await match('mmu')).toMatchObject({ status: 200, body: { connection: { lastUsedAt: expect.any(String), printers: [{ status: 'matched', printerId: 'mmu' }] } } });

  const first = await print();

  expect(first).toMatchObject({ status: 201, body: { print: { printerId: 'mmu', printerName: 'MK3.9', connectionName: 'Workshop', recordedBy: `connection:${id}` } } });
  expect(await print()).toEqual({ status: 200, body: first.body });
  expect(left('black')).toBe(458);
  expect((await person('GET', '/spools/black/usage', { spoolId: 'black' })).body.usageEvents).toMatchObject([{ connectionName: 'Workshop', printerName: 'MK3.9' }]);
});

test('a print from a printer nobody matched yet waits for a spool, unless a tag says which', async () => {
  await report();
  await print([{ slot: 1, grams: 42 }, { slot: 2, grams: 10, tagInstanceUuid: 'uuid-1' }]);

  expect(await waiting()).toEqual([expect.objectContaining({ name: 'Benchy', slot: 1, printerName: 'Shed MK3.9', usedWeightG: 42 })]);
  expect([left('black'), left('tagged')]).toEqual([500, 490]);
});

test('leaving a printer out ignores its prints, also those that were waiting', async () => {
  await report();
  await print();
  await match(null);

  expect(await waiting()).toEqual([]);
  expect(await print(undefined, { printId: 'print-2' })).toEqual({ status: 200, body: { print: null } });
  expect(await waiting()).toEqual([]);
});

test('removing a printer leaves it out, also for late prints, until it is matched again', async () => {
  await report();
  await match('mmu');
  await person('DELETE', '/printers/mmu', { printerId: 'mmu' });

  expect(await print()).toEqual({ status: 200, body: { print: null } });
  expect((await readTag('uuid-1')).body).toEqual({ loaded: null });
  expect((await person('GET', '/connections')).body.connections[0].printers).toMatchObject([{ status: 'left_out' }]);

  const { printer } = (await person('POST', '/printers', {}, { name: 'New', slotCount: 1, slotWord: 'slot' })).body;
  await match(printer.id);
  expect(await print()).toMatchObject({ status: 201, body: { print: { printerId: printer.id } } });
});

test('a printer it never reported is a 404, so it knows to report it', async () => {
  expect(await print()).toMatchObject({ status: 404, body: { error: { message: 'Report this printer first' } } });
  expect((await readTag('uuid-1')).status).toBe(404);
});

test('reads the printers, and writes down that it was used', async () => {
  expect(await plugin('GET', '/printers')).toMatchObject({ status: 200, body: { printers: [{ id: 'mmu' }] } });
  expect(mockTable.item('WORKSPACE#ws-1', `CONNECTION#${id}`)!.lastUsedAt).toEqual(expect.any(String));
});

test('disconnecting keeps what it reported', async () => {
  await report();
  await match('mmu');
  await print();

  expect((await person('DELETE', `/connections/${id}`, { connectionId: id })).status).toBe(204);

  expect((await print(undefined, { printId: 'print-2' })).status).toBe(404);
  expect((await person('GET', '/connections')).body).toEqual({ connections: [] });
  expect(left('black')).toBe(458);
});

describe('a tag read in a slot', () => {
  beforeEach(async () => {
    await report();
    await match('mmu');
  });

  test('loads the one spool that has it', async () => {
    expect(await readTag('UUID-1')).toMatchObject({ status: 200, body: { loaded: { slot: 1, spoolId: 'tagged', loadedBy: `connection:${id}` } } });
    expect(inSlot()).toBe('tagged');
  });

  test.each([['nobody has', 'uuid-9'], ['two spools have', 'uuid-2']])('empties the slot for one that %s', async (_what, tag) => {
    await loadByHand('black');

    expect((await readTag(tag)).body).toEqual({ loaded: null });
    expect(inSlot()).toBeUndefined();
  });

  test('changes nothing when it is read again, so a choice made by hand stays', async () => {
    await readTag('uuid-2');
    await loadByHand('twin-a');
    const before = mockTable.items();

    expect((await readTag('uuid-2')).body.loaded).toMatchObject({ spoolId: 'twin-a' });
    expect(mockTable.items().filter(({ type }) => type !== 'CONNECTION')).toEqual(before.filter(({ type }) => type !== 'CONNECTION'));

    await readTag('uuid-1');
    expect(inSlot()).toBe('tagged');
  });

  test('replaces a spool that was loaded in the same moment', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-28T10:00:00Z'));
    await loadByHand('twin-a');

    expect((await readTag('uuid-1')).status).toBe(200);
    expect(inSlot()).toBe('tagged');
    const loads = mockTable.items().filter(({ type, slot }) => type === 'LOAD' && slot === 1);
    expect(loads.map(({ spoolId, unloadedAt }) => [spoolId, unloadedAt !== undefined])).toEqual([['twin-a', true], ['tagged', false]]);
  });

  test('loads its spool again after the slot was emptied', async () => {
    await readTag('uuid-1');
    expect((await plugin('DELETE', '/printers/theirs/slots/1', { printerId: 'theirs', slot: '1' })).status).toBe(204);
    expect(inSlot()).toBeUndefined();

    await readTag('uuid-1');
    expect(inSlot()).toBe('tagged');
  });

  test('does nothing on a printer that is left out', async () => {
    await match(null);
    await loadByHand('black');

    expect((await readTag('uuid-1')).body).toEqual({ loaded: null });
    expect((await plugin('DELETE', '/printers/theirs/slots/1', { printerId: 'theirs', slot: '1' })).status).toBe(204);
    expect(inSlot()).toBe('black');
  });

  test('is a 404 for a slot the printer does not have', async () => {
    expect((await readTag('uuid-1', '6')).status).toBe(404);
  });
});
