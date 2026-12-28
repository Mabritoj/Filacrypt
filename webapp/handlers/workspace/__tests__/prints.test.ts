/** The print routes from request to stored items, over an in-memory table. */
import { createFakeTable, type FakeTable } from '../../../layers/common/test/fakeTable.js';
import { jsonBody, workspaceEvent } from './helpers.js';

let mockTable: FakeTable;
// The handler makes its services once, so they get a table that passes every call on to this test's.
jest.mock('data-layer', () => ({
  ...jest.requireActual('data-layer'),
  getMainTable: () => new Proxy({}, { get: (_target, method: keyof FakeTable) => (...args: never[]) => (mockTable[method] as (...args: never[]) => unknown)(...args) }),
}));

import { handler } from '../index.js';

const WS = '/workspaces/ws-1';
const call = async (method: string, path: string, pathParameters: Record<string, string> = {}, body?: unknown) => {
  const result = await handler(workspaceEvent(method, `${WS}${path}`, { pathParameters: { workspaceId: 'ws-1', ...pathParameters }, body }));
  return { status: result.statusCode, body: result.body ? jsonBody(result) : undefined };
};
const record = (used: object[], more: object = {}) =>
  call('POST', '/prints', {}, { printId: 'print-1', printerId: 'mmu', name: 'Benchy', outcome: 'finished', startedAt: '2026-12-28T10:00:00Z', endedAt: '2026-12-28T12:00:00Z', used, ...more });
const load = (slot: string, spoolId: string, from: string, to?: string) =>
  mockTable.seed({ PK: 'WORKSPACE#ws-1', SK: `LOAD#mmu#${slot}#2026-12-28T${from}:00.000Z`, type: 'LOAD', spoolId, ...(to ? { unloadedAt: `2026-12-28T${to}:00.000Z` } : {}) });
const left = (id: string) => mockTable.item('WORKSPACE#ws-1', `SPOOL#${id}`)!.remainingWeightG;

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockTable = createFakeTable(
    { PK: 'WORKSPACE#ws-1', SK: 'PRINTER#mmu', type: 'PRINTER', id: 'mmu', name: 'MK3.9', slotCount: 5, slotWord: 'slot' },
    ...['black', 'orange', 'tagged'].map((id) => ({
      PK: 'WORKSPACE#ws-1', SK: `SPOOL#${id}`, type: 'SPOOL', id, materialType: 'PLA', status: 'stored', netWeightG: 1000, remainingWeightG: 500, filamentDiameterMm: 1.75,
      ...(id === 'tagged' ? { instanceUuid: 'uuid-1' } : {}),
    })),
  );
});
afterEach(() => jest.restoreAllMocks());

test('a print is charged to what was in each slot when it started, and only once', async () => {
  load('01', 'black', '08:00', '12:30');
  load('01', 'orange', '12:31');

  const first = await record([{ slot: 1, grams: 42 }]);

  expect(first).toMatchObject({ status: 201, body: { print: { id: 'print-1', printerName: 'MK3.9', parts: [{ slot: 1, charges: [{ spoolId: 'black', usedWeightG: 42 }] }] } } });
  expect(await record([{ slot: 1, grams: 42 }])).toEqual({ status: 200, body: first.body });
  expect([left('black'), left('orange')]).toEqual([458, 500]);
  expect(await call('GET', '/spools/black/usage', { spoolId: 'black' })).toMatchObject({ status: 200, body: { usageEvents: [{ printJobName: 'Benchy', usedWeightG: 42, slot: 1 }] } });
});

test('the tag the printer read wins over what was loaded here; one that no spool has does not', async () => {
  load('01', 'black', '08:00');

  await record([{ slot: 1, grams: 10, tagInstanceUuid: 'UUID-1' }]);
  await record([{ slot: 1, grams: 10, tagInstanceUuid: 'uuid-9' }], { printId: 'print-2' });

  expect([left('tagged'), left('black')]).toEqual([490, 490]);
});

test('without a start, it is what was in the slot at the end', async () => {
  load('01', 'black', '08:00', '11:00');
  load('01', 'orange', '11:30');

  await record([{ slot: 1, grams: 10 }], { startedAt: undefined });

  expect([left('black'), left('orange')]).toEqual([500, 490]);
});

test('a slot nobody loaded needs a spool, until someone chooses it', async () => {
  await record([{ slot: 3, grams: 42 }]);
  const waiting = () => call('GET', '/prints/needs-spool');
  expect(await waiting()).toMatchObject({ status: 200, body: { waiting: [{ printId: 'print-1', slot: 3, name: 'Benchy', usedWeightG: 42 }] } });

  const slot = ['/prints/print-1/slots/3/spool', { printId: 'print-1', slot: '3' }] as const;
  expect(await call('PUT', ...slot, { spoolId: 'black' })).toMatchObject({ status: 200, body: { print: { parts: [{ charges: [{ spoolId: 'black' }] }] } } });
  expect(await waiting()).toEqual({ status: 200, body: { waiting: [] } });
  expect(await call('PUT', ...slot, { spoolId: 'orange' })).toMatchObject({ status: 409, body: { error: { code: 'PRINT_CHANGED' } } });
  expect(await call('PUT', ...slot, { spoolId: 'orange', fromSpoolId: 'black' })).toMatchObject({ status: 200 });
  expect([left('black'), left('orange')]).toEqual([500, 458]);
});

test('a printer that was removed records nothing new, but still answers for its old prints', async () => {
  await record([{ slot: 1, grams: 1, spoolId: 'black' }]);
  await call('DELETE', '/printers/mmu', { printerId: 'mmu' });

  expect((await record([{ slot: 1, grams: 1, spoolId: 'black' }])).status).toBe(200);
  expect(await record([{ slot: 1, grams: 1, spoolId: 'black' }], { printId: 'print-2' })).toMatchObject({ status: 404, body: { error: { message: 'Printer not found' } } });
  expect(left('black')).toBe(499);
});

test('a bad print lists every wrong field and changes nothing', async () => {
  const result = await record([{ slot: 1, grams: -4, spoolId: 'black' }], { name: '' });

  expect(result).toMatchObject({ status: 400, body: { error: { code: 'VALIDATION_ERROR', fields: [{ field: 'name' }, { field: 'used.0.grams' }] } } });
  expect(left('black')).toBe(500);
});

test('a weight set from an outdated page is refused, and the print stays counted', async () => {
  await record([{ slot: 1, grams: 42, spoolId: 'black' }]);

  const update = (body: object) => call('PATCH', '/spools/black', { spoolId: 'black' }, body);
  expect(await update({ remainingWeightG: 400, expectedRemainingWeightG: 500 })).toMatchObject({ status: 409, body: { error: { code: 'WEIGHT_CHANGED' } } });
  expect(left('black')).toBe(458);
  expect(await update({ remainingWeightG: 400, expectedRemainingWeightG: 458 })).toMatchObject({ status: 200, body: { spool: { remainingWeightG: 400 } } });
});
