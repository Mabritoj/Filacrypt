/** Who hears what after each change, from request to the message that is sent, over an in-memory table. */
import { createFakeTable, type FakeTable } from '../../../layers/common/test/fakeTable.js';
import { jsonBody, workspaceEvent } from './helpers.js';

let mockTable: FakeTable;
jest.mock('data-layer', () => ({
  ...jest.requireActual('data-layer'),
  getMainTable: () => new Proxy({}, { get: (_target, method: keyof FakeTable) => (...args: never[]) => (mockTable[method] as (...args: never[]) => unknown)(...args) }),
}));

import { handler } from '../index.js';

let fetch: jest.SpyInstance;
let logs: jest.SpyInstance;

const call = async (method: string, path: string, body?: unknown, more: object = {}) => {
  const [, , , , id, , sub] = `/workspaces/ws-1${path}`.split('/');
  const pathParameters = { workspaceId: 'ws-1', spoolId: id, printerId: id, printId: id, connectionId: id, userId: id, slot: sub };
  const result = await handler(workspaceEvent(method, `/workspaces/ws-1${path}`, { pathParameters, body, requestId: 'req-1', ...more }));
  return { status: result.statusCode, body: result.body ? jsonBody(result) : undefined };
};
/** The messages about changes sent since the last look, by channel. Those about notifications are in notifications.test.ts. */
const heard = () => {
  const sent = fetch.mock.calls.map(([, init]) => JSON.parse(init.body)).map(({ channel, events }) => [channel, ...events.map((event: string) => JSON.parse(event))])
    .filter(([, { type }]) => type !== 'notification.changed');
  fetch.mockClear();
  return Object.fromEntries(sent);
};
/** What one message to everyone looks like. */
const everyone = (change: object) => {
  const message = { ...change, workspaceId: 'ws-1', requestId: 'req-1' };
  return { '/users/user-1': message, '/users/user-2': message };
};

const member = (userId: string, role: string) => ({ PK: 'WORKSPACE#ws-1', SK: `MEMBER#${userId}`, type: 'MEMBERSHIP', userId, workspaceId: 'ws-1', role });
const spool = (id: string, more: object = {}) => ({
  ...{ PK: 'WORKSPACE#ws-1', SK: `SPOOL#${id}`, type: 'SPOOL', id, workspaceId: 'ws-1', materialType: 'PLA', status: 'stored', netWeightG: 1000, remainingWeightG: 500 },
  ...more,
});
const print = (used: object[], printId = 'print-1') =>
  call('POST', '/prints', { printId, printerId: 'mmu', name: 'Benchy', outcome: 'finished', startedAt: '2026-12-27T10:00:00Z', endedAt: '2026-12-27T12:00:00Z', used });

beforeEach(() => {
  logs = jest.spyOn(console, 'log').mockImplementation(() => {});
  fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"successful":[],"failed":[]}'));
  mockTable = createFakeTable(
    member('user-1', 'owner'),
    member('user-2', 'member'),
    { PK: 'WORKSPACE#ws-1', SK: 'PRINTER#mmu', type: 'PRINTER', id: 'mmu', name: 'MK3.9', slotCount: 5, slotWord: 'slot', createdAt: '2026-12-01T00:00:00.000Z' },
    spool('black'),
    spool('orange'),
  );
});
afterEach(() => jest.restoreAllMocks());

test('adding, changing and deleting a spool', async () => {
  const input = { brand: 'Prusament', materialType: 'PLA', materialName: 'Azure Blue', colorHex: '#2f78c4', netWeightG: 1000, remainingWeightG: 1000, filamentDiameterMm: 1.75, tags: [], status: 'stored' };
  const { body } = await call('POST', '/spools', input);
  expect(heard()).toEqual(everyone({ type: 'spool.changed', spoolIds: [body.spool.id] }));

  await call('PATCH', '/spools/black', { remainingWeightG: 400 });
  expect(heard()).toEqual(everyone({ type: 'spool.changed', spoolIds: ['black'] }));

  await call('DELETE', '/spools/black');
  expect(heard()).toEqual(everyone({ type: 'spool.changed', spoolIds: ['black'] }));
});

test('printers and what is in them, with every spool that moved', async () => {
  const { body } = await call('POST', '/printers', { name: 'CORE One', slotCount: 1, slotWord: 'slot' });
  expect(heard()).toEqual(everyone({ type: 'printer.changed', spoolIds: [] }));
  await call('PATCH', `/printers/${body.printer.id}`, { name: 'CORE One Gen 2' });
  expect(heard()).toEqual(everyone({ type: 'printer.changed', spoolIds: [] }));

  await call('PUT', '/printers/mmu/slots/1', { spoolId: 'black' });
  expect(heard()).toEqual(everyone({ type: 'printer.changed', spoolIds: ['black'] }));
  await call('PUT', '/printers/mmu/slots/1', { spoolId: 'orange' });
  expect(heard()).toEqual(everyone({ type: 'printer.changed', spoolIds: ['orange', 'black'] }));
  await call('PUT', '/printers/mmu/slots/1', { spoolId: 'orange' });
  expect(heard()).toEqual({});

  await call('DELETE', '/spools/orange');
  expect(heard()).toEqual(everyone({ type: 'printer.changed', spoolIds: ['orange'] }));
  await call('DELETE', '/printers/mmu/slots/1');
  expect(heard()).toEqual({});

  await call('PUT', '/printers/mmu/slots/2', { spoolId: 'black' });
  heard();
  await call('DELETE', '/printers/mmu');
  expect(heard()).toEqual(everyone({ type: 'printer.changed', spoolIds: ['black'] }));
});

test('a print sends one message, however many spools it used, and none when it is sent twice', async () => {
  const used = [{ slot: 1, grams: 10, spoolId: 'black' }, { slot: 2, grams: 20, spoolId: 'orange' }, { slot: 3, grams: 5, spoolId: 'black' }];
  await print(used);
  expect(heard()).toEqual(everyone({ type: 'print.changed', spoolIds: ['black', 'orange'], waitingChanged: false }));
  await print(used);
  expect(heard()).toEqual({});
});

test('a print that needs a spool says so, and so does choosing one', async () => {
  await print([{ slot: 1, grams: 10 }]);
  expect(heard()).toEqual(everyone({ type: 'print.changed', spoolIds: [], waitingChanged: true }));

  await call('PUT', '/prints/print-1/slots/1/spool', { spoolId: 'black' });
  expect(heard()).toEqual(everyone({ type: 'print.changed', spoolIds: ['black'], waitingChanged: true }));
  await call('PUT', '/prints/print-1/slots/1/spool', { spoolId: 'orange', fromSpoolId: 'black' });
  expect(heard()).toEqual(everyone({ type: 'print.changed', spoolIds: ['orange', 'black'], waitingChanged: false }));
});

test('nothing is sent for a request that is refused, or only reads', async () => {
  expect((await call('PATCH', '/spools/black', { remainingWeightG: 'lots' })).status).toBe(400);
  expect((await call('DELETE', '/spools/nope')).status).toBe(404);
  await call('GET', '/spools');
  expect(heard()).toEqual({});
});

test('someone who was removed hears nothing more', async () => {
  await call('DELETE', '/members/user-2');
  await call('PATCH', '/spools/black', { remainingWeightG: 400 });
  expect(Object.keys(heard())).toEqual(['/users/user-1']);
});

test('a message that cannot be sent never fails the change, and is logged', async () => {
  fetch.mockImplementation(async (_url, init) => {
    if (init.body.includes('user-1')) throw new Error('AppSync is away');
    return new Response('{}');
  });

  expect(await call('PATCH', '/spools/black', { remainingWeightG: 400 })).toMatchObject({ status: 200, body: { spool: { remainingWeightG: 400 } } });

  const errors = logs.mock.calls.map(([line]) => JSON.parse(line)).filter(({ level }) => level === 'ERROR');
  expect(errors).toMatchObject([{ message: 'Change saved but not everyone was told', told: 1, errors: ['AppSync is away'], correlationId: 'req-1' }]);
});

test('members that cannot be read do not fail the change either', async () => {
  mockTable.query = async () => { throw new Error('throttled'); };
  expect((await call('PATCH', '/spools/black', { status: 'archived' })).status).toBe(200);
  expect(logs.mock.calls.map(([line]) => JSON.parse(line).message)).toContain('Change saved but nobody was told');
});
