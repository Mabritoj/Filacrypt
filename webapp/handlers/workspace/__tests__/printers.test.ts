/** The printer routes from request to stored items, over an in-memory table. */
import { createFakeTable, type FakeTable } from '../../../layers/common/test/fakeTable.js';
import { jsonBody, workspaceEvent } from './helpers.js';

let mockTable: FakeTable;
// The handler makes its services once, so they get a table that passes every call on to this test's.
jest.mock('data-layer', () => ({
  ...jest.requireActual('data-layer'),
  getMainTable: () => new Proxy({}, { get: (_target, method: keyof FakeTable) => (...args: never[]) => (mockTable[method] as (...args: never[]) => unknown)(...args) }),
}));

import { handler } from '../index.js';

const PRINTERS = '/workspaces/ws-1/printers';
const call = async (method: string, path: string, body?: unknown, query?: Record<string, string>) => {
  const [, printerId, , slot] = path.replace(PRINTERS, '').split('/');
  const spoolId = /spools\/(.+)/.exec(path)?.[1];
  const pathParameters = Object.fromEntries(Object.entries({ workspaceId: 'ws-1', printerId, slot, spoolId }).filter(([, value]) => value)) as Record<string, string>;
  const event = workspaceEvent(method, path, { pathParameters, body });
  const result = await handler({ ...event, queryStringParameters: query } as typeof event);
  return { status: result.statusCode, body: result.body ? jsonBody(result) : undefined };
};
const spool = (id: string) => mockTable.item('WORKSPACE#ws-1', `SPOOL#${id}`);

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockTable = createFakeTable(
    ...['black', 'orange'].map((id) => ({ PK: 'WORKSPACE#ws-1', SK: `SPOOL#${id}`, type: 'SPOOL', id, status: 'stored', remainingWeightG: 500 })),
  );
});
afterEach(() => jest.restoreAllMocks());

test('a printer from adding it to removing it', async () => {
  const added = await call('POST', PRINTERS, { name: ' MK3.9 ', slotCount: 5, slotWord: 'slot' });
  expect(added).toMatchObject({ status: 201, body: { printer: { name: 'MK3.9', slotCount: 5, workspaceId: 'ws-1', slots: [] } } });
  const printer = `${PRINTERS}/${added.body.printer.id}`;

  const loaded = await call('PUT', `${printer}/slots/2`, { spoolId: 'black', expectedSpoolId: null });
  expect(loaded).toEqual({ status: 200, body: { loaded: { slot: 2, spoolId: 'black', loadedAt: expect.any(String), loadedBy: 'user-1' } } });
  expect(await call('GET', PRINTERS)).toMatchObject({ status: 200, body: { printers: [{ name: 'MK3.9', slots: [{ slot: 2, spoolId: 'black' }] }] } });
  expect(await call('GET', `${printer}/slots/2`)).toMatchObject({ status: 200, body: { slot: { loaded: { spoolId: 'black' }, recentSpoolIds: [] } } });

  expect(await call('PATCH', printer, { slotCount: 1 })).toMatchObject({ status: 409, body: { error: { code: 'SLOTS_IN_USE' } } });
  expect(await call('PATCH', printer, { name: 'MMU' })).toMatchObject({ status: 200, body: { printer: { name: 'MMU', slotCount: 5 } } });

  expect(await call('DELETE', `${printer}/slots/2`, undefined, { expectedSpoolId: 'orange' })).toMatchObject({ status: 409, body: { error: { code: 'SLOT_CHANGED' } } });
  expect(await call('DELETE', `${printer}/slots/2`, undefined, { expectedSpoolId: 'black' })).toEqual({ status: 204, body: undefined });

  await call('PUT', `${printer}/slots/1`, { spoolId: 'orange' });
  expect((await call('DELETE', printer)).status).toBe(204);
  expect(spool('orange')).toMatchObject({ status: 'stored' });
  expect(await call('GET', PRINTERS)).toEqual({ status: 200, body: { printers: [] } });
});

test('a bad request lists every wrong field and saves nothing', async () => {
  const result = await call('POST', PRINTERS, { name: '', slotCount: 99, color: 'red' });

  expect(result.status).toBe(400);
  expect(result.body.error).toMatchObject({
    code: 'VALIDATION_ERROR',
    fields: [
      { field: 'name', message: "can't be blank" },
      { field: 'slotCount', message: 'can be at most 20' },
      { field: 'slotWord', message: 'is required' },
      { field: 'color', message: "isn't a known field" },
    ],
  });
  expect((await call('GET', PRINTERS)).body.printers).toEqual([]);
});

test('deleting a spool that is in a printer frees its slot', async () => {
  const { body } = await call('POST', PRINTERS, { name: 'CORE One', slotCount: 1, slotWord: 'slot' });
  await call('PUT', `${PRINTERS}/${body.printer.id}/slots/1`, { spoolId: 'black' });

  expect((await call('DELETE', '/workspaces/ws-1/spools/black')).status).toBe(204);

  expect(spool('black')).toBeUndefined();
  expect((await call('GET', PRINTERS)).body.printers[0].slots).toEqual([]);
});
