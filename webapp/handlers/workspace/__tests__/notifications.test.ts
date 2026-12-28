/** Who is notified of what after a print, from request to each person's list, over an in-memory table. */
import { createFakeTable, type FakeTable } from '../../../layers/common/test/fakeTable.js';
import { identityEvent } from '../../identity/__tests__/helpers.js';
import { jsonBody, workspaceEvent } from './helpers.js';

let mockTable: FakeTable;
jest.mock('data-layer', () => ({
  ...jest.requireActual('data-layer'),
  getMainTable: () => new Proxy({}, { get: (_target, method: keyof FakeTable) => (...args: never[]) => (mockTable[method] as (...args: never[]) => unknown)(...args) }),
}));

import { handler as identity } from '../../identity/index.js';
import { handler as workspace } from '../index.js';

let fetch: jest.SpyInstance;
let logs: jest.SpyInstance;

const send = async (method: string, path: string, pathParameters: Record<string, string> = {}, body?: unknown, more: object = {}) => {
  const result = await workspace(workspaceEvent(method, `/workspaces/ws-1${path}`, { pathParameters: { workspaceId: 'ws-1', ...pathParameters }, body, ...more }));
  return { status: result.statusCode, body: result.body ? jsonBody(result) : undefined };
};
const me = async (userId: string, method: string, path: string, body?: unknown, query?: Record<string, string>) => {
  const result = await identity({ ...identityEvent(method, `/me/${path}`, { userId, body }), queryStringParameters: query });
  return { status: result.statusCode, body: result.body ? jsonBody(result) : undefined };
};
const list = async (userId: string) => (await me(userId, 'GET', 'notifications')).body;
/** Those from one print share a moment, so their order says nothing. */
const kinds = async (userId: string) => (await list(userId)).notifications.map(({ kind }: { kind: string }) => kind).sort();
/** Whose open pages heard that their notifications changed, since the last look. */
const heard = () => {
  const sent = fetch.mock.calls.map(([, init]) => JSON.parse(init.body)).filter(({ events }) => JSON.parse(events[0]).type === 'notification.changed');
  fetch.mockClear();
  return sent.map(({ channel }) => channel.replace('/users/', '')).sort();
};

const member = (userId: string, role: string, filamentPermissions?: object) => ({
  ...{ PK: 'WORKSPACE#ws-1', SK: `MEMBER#${userId}`, type: 'MEMBERSHIP', role },
  ...(filamentPermissions ? { filamentPermissions } : {}),
});
const spool = (id: string, remainingWeightG = 500, more: object = {}) => ({
  ...{ PK: 'WORKSPACE#ws-1', SK: `SPOOL#${id}`, type: 'SPOOL', id, materialType: 'PLA', materialName: `Galaxy ${id}`, status: 'stored', netWeightG: 1000, remainingWeightG },
  ...more,
});
const print = (used: object[], more: { printId?: string; restarted?: boolean } = {}) =>
  send('POST', '/prints', {}, { printId: 'print-1', printerId: 'mmu', name: 'Benchy', outcome: 'finished', startedAt: '2026-12-27T10:00:00Z', endedAt: '2026-12-27T12:00:00Z', used, ...more });
const choose = (spoolId: string, slot = '1', more: object = {}) => send('PUT', `/prints/print-1/slots/${slot}/spool`, { printId: 'print-1', slot }, { spoolId, ...more });

beforeEach(() => {
  logs = jest.spyOn(console, 'log').mockImplementation(() => {});
  fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'));
  mockTable = createFakeTable(
    { PK: 'WORKSPACE#ws-1', SK: 'METADATA', type: 'WORKSPACE', id: 'ws-1', name: 'Shop', lowStockThresholdG: 200 },
    member('owner', 'owner'),
    member('editor', 'member', { create: false, read: true, update: true, delete: false }),
    member('viewer', 'member', { create: false, read: true, update: false, delete: false }),
    member('nobody', 'member', { create: false, read: false, update: false, delete: false }),
    { PK: 'WORKSPACE#ws-1', SK: 'PRINTER#mmu', type: 'PRINTER', id: 'mmu', name: 'MK3.9', slotCount: 5, slotWord: 'slot', createdAt: '2026-12-01T00:00:00.000Z' },
    spool('black'),
    spool('low', 150),
    spool('petg', 500, { materialType: 'PETG' }),
  );
});
afterEach(() => jest.restoreAllMocks());

test('an ordinary print notifies nobody', async () => {
  await print([{ slot: 1, grams: 42, spoolId: 'black' }]);
  expect(await kinds('owner')).toEqual([]);
  expect(heard()).toEqual([]);
});

describe('a print that needs a spool', () => {
  test('is for the members who can choose one, once however many slots need it', async () => {
    const { body } = await print([{ slot: 1, grams: 42 }, { slot: 2, grams: 5 }]);

    const { notifications, unreadCount } = await list('owner');
    expect(notifications).toEqual([
      {
        id: expect.stringMatching(/^[\w.:-]+$/),
        kind: 'needs_spool',
        workspaceId: 'ws-1',
        createdAt: body.print.recordedAt,
        printId: 'print-1',
        printName: 'Benchy',
        printerName: 'MK3.9',
        read: false,
        done: false,
      },
    ]);
    expect(unreadCount).toBe(1);
    expect(await kinds('editor')).toEqual(['needs_spool']);
    expect(await kinds('viewer')).toEqual([]);
    expect(await kinds('nobody')).toEqual([]);
    expect(heard()).toEqual(['editor', 'owner']);
  });

  test('sent twice notifies once', async () => {
    await print([{ slot: 1, grams: 42 }]);
    heard();
    await print([{ slot: 1, grams: 42 }]);
    expect(await kinds('owner')).toEqual(['needs_spool']);
    expect(heard()).toEqual([]);
  });

  test('is done for everyone once all of it has a spool', async () => {
    await print([{ slot: 1, grams: 42 }, { slot: 2, grams: 5 }]);
    heard();
    await choose('black', '1');
    expect((await list('owner')).unreadCount).toBe(1);
    expect(heard()).toEqual([]);

    await choose('black', '2');
    expect(await list('owner')).toMatchObject({ unreadCount: 0, notifications: [{ read: true, done: true }] });
    expect(await list('editor')).toMatchObject({ unreadCount: 0, notifications: [{ done: true }] });
    expect(heard()).toEqual(['editor', 'owner']);
  });

  test('is done when its printer is left out', async () => {
    const { connection } = (await send('POST', '/connections', {}, { name: 'Workshop' })).body;
    const connectionId = connection.id;
    await send('PUT', `/connections/${connectionId}/printers`, { connectionId }, { printers: [{ id: 'theirs', name: 'Shed', slotCount: 1, slotWord: 'slot' }] }, { connection: connectionId });
    await send('POST', '/prints', {}, { printId: 'p', printerId: 'theirs', name: 'Benchy', outcome: 'finished', endedAt: '2026-12-27T12:00:00Z', used: [{ slot: 1, grams: 5 }] }, { connection: connectionId });
    expect(await kinds('owner')).toEqual(['needs_spool']);

    await send('PATCH', `/connections/${connectionId}`, { connectionId }, { printers: [{ id: 'theirs', printerId: null }] });
    expect((await list('owner')).notifications).toMatchObject([{ done: true }]);
  });
});

describe('a spool running low', () => {
  test('is for everyone who can see it, when a print takes it below the threshold', async () => {
    await print([{ slot: 1, grams: 301, spoolId: 'black' }]);

    expect((await list('viewer')).notifications).toMatchObject([{ kind: 'low_stock', spoolId: 'black', spoolName: 'Galaxy black', remainingWeightG: 199 }]);
    expect(await kinds('owner')).toEqual(['low_stock']);
    expect(await kinds('nobody')).toEqual([]);
  });

  test('says nothing at the threshold, or about a spool that was below it already', async () => {
    await print([{ slot: 1, grams: 300, spoolId: 'black' }, { slot: 2, grams: 10, spoolId: 'low' }]);
    expect(await kinds('owner')).toEqual([]);
  });

  test('comes again only after it was above it', async () => {
    await print([{ slot: 1, grams: 301, spoolId: 'black' }]);
    await print([{ slot: 1, grams: 1, spoolId: 'black' }], { printId: 'print-2' });
    expect(await kinds('owner')).toEqual(['low_stock']);

    await send('PATCH', '/spools/black', { spoolId: 'black' }, { remainingWeightG: 250 });
    await send('POST', '/prints', {}, { printId: 'print-3', printerId: 'mmu', name: 'B', outcome: 'cancelled', endedAt: new Date(Date.now() + 1000).toISOString(), used: [{ slot: 1, grams: 60, spoolId: 'black' }] });
    expect(await kinds('owner')).toEqual(['low_stock', 'low_stock']);
  });

  test('also when choosing its spool for a print does it', async () => {
    await print([{ slot: 1, grams: 400 }]);
    await choose('black');
    expect(await kinds('viewer')).toEqual(['low_stock']);
  });
});

describe('a print to check', () => {
  test('links to the first spool, with every reason', async () => {
    await print([{ slot: 1, grams: 1, spoolId: 'black', materialType: 'PLA' }, { slot: 2, grams: 1, spoolId: 'petg', materialType: 'ASA' }], { restarted: true });

    expect((await list('editor')).notifications).toMatchObject([{ kind: 'check_print', spoolId: 'black', spoolName: 'Galaxy black', printName: 'Benchy', reasons: ['other_material', 'restarted'] }]);
    expect(await kinds('viewer')).toEqual([]);
  });

  test('also when another part of it needs a spool', async () => {
    await print([{ slot: 1, grams: 1 }, { slot: 2, grams: 1, spoolId: 'black' }], { restarted: true });
    expect(await kinds('owner')).toEqual(['check_print', 'needs_spool']);
  });

  test('not for what explains itself, or a part that needs a spool anyway', async () => {
    mockTable.seed(spool('black', 250, { weighedAt: '2026-12-28T00:00:00.000Z' }));
    await print([{ slot: 1, grams: 10, spoolId: 'black' }, { slot: 2, grams: 5 }]);
    expect(await kinds('owner')).toEqual(['needs_spool']);
  });
});

describe('settings', () => {
  test('are all on, and turning one off stops it for that person only', async () => {
    expect((await me('owner', 'GET', 'notification-settings')).body).toEqual({ settings: { needs_spool: true, low_stock: true, check_print: true } });
    expect((await me('owner', 'PATCH', 'notification-settings', { needs_spool: false })).body.settings).toEqual({ needs_spool: false, low_stock: true, check_print: true });

    await print([{ slot: 1, grams: 1 }, { slot: 2, grams: 400, spoolId: 'black' }]);
    expect(await kinds('owner')).toEqual(['low_stock']);
    expect(await kinds('editor')).toEqual(['low_stock', 'needs_spool']);

    await me('owner', 'PATCH', 'notification-settings', { needs_spool: true, low_stock: false });
    expect((await me('owner', 'GET', 'notification-settings')).body.settings).toEqual({ needs_spool: true, low_stock: false, check_print: true });
    expect((await me('owner', 'PATCH', 'notification-settings', { email: true, low_stock: 'no' })).status).toBe(400);
  });
});

describe('reading', () => {
  test('marks only your own, and only the ones you name', async () => {
    await print([{ slot: 1, grams: 1 }, { slot: 2, grams: 400, spoolId: 'black' }]);
    const [first, second] = (await list('owner')).notifications;

    expect((await me('owner', 'PATCH', 'notifications', { readIds: [first.id, 'not-there', first.id] })).status).toBe(204);
    expect(await list('owner')).toMatchObject({ unreadCount: 1, notifications: [{ id: first.id, read: true, done: false }, { id: second.id, read: false }] });
    expect((await list('editor')).unreadCount).toBe(2);
    expect(mockTable.item('USER#owner', 'NOTIFICATION#not-there')).toBeUndefined();

    expect((await me('owner', 'PATCH', 'notifications', { readIds: [] })).status).toBe(400);
    expect((await me('owner', 'PATCH', 'notifications', { readIds: ['a#b'] })).status).toBe(400);
  });

  test('shows the newest first, of one workspace if asked, and nothing that has expired', async () => {
    const stored = (n: number, more: object = {}) => ({ PK: 'USER#owner', SK: `NOTIFICATION#2026-12-0${n}`, type: 'NOTIFICATION', id: `2026-12-0${n}`, kind: 'low_stock', workspaceId: 'ws-1', expiresAt: 9e9, ...more });
    mockTable.seed(stored(1), stored(2, { workspaceId: 'ws-2' }), stored(3, { expiresAt: 1 }), stored(4));
    const ids = async (query?: Record<string, string>) => (await me('owner', 'GET', 'notifications', undefined, query)).body.notifications.map(({ id }: { id: string }) => id);

    expect(await ids()).toEqual(['2026-12-04', '2026-12-02', '2026-12-01']);
    expect(await ids({ workspaceId: 'ws-1' })).toEqual(['2026-12-04', '2026-12-01']);
    expect((await list('owner')).notifications[0]).not.toHaveProperty('expiresAt');
  });
});

test('goes after 90 days', async () => {
  const before = Date.now() / 1000;
  await print([{ slot: 1, grams: 1 }]);
  const [item] = mockTable.items().filter(({ type }) => type === 'NOTIFICATION');
  expect(((item.expiresAt as number) - before) / 86_400).toBeCloseTo(90, 2);
});

test('someone who is removed keeps no notifications from this workspace', async () => {
  await print([{ slot: 1, grams: 1 }]);
  mockTable.seed({ PK: 'USER#editor', SK: 'NOTIFICATION#other', type: 'NOTIFICATION', id: 'other', kind: 'low_stock', workspaceId: 'ws-2', expiresAt: 9e9 });
  await send('DELETE', '/members/editor', { userId: 'editor' });
  expect((await list('editor')).notifications).toMatchObject([{ id: 'other' }]);
});

test('a notification that cannot be saved never fails the print, or keeps it from others', async () => {
  const { put } = mockTable;
  mockTable.put = async (params) => {
    if (params.Item!.PK === 'USER#owner') throw new Error('throttled');
    return put(params);
  };
  expect((await print([{ slot: 1, grams: 1 }])).status).toBe(201);
  expect(await kinds('editor')).toEqual(['needs_spool']);
  expect(heard()).toEqual(['editor']);

  mockTable.batchGet = async () => { throw new Error('away'); };
  expect((await print([{ slot: 1, grams: 1 }], { printId: 'print-2' })).status).toBe(201);
  const errors = logs.mock.calls.map(([line]) => JSON.parse(line)).filter(({ level }) => level === 'ERROR');
  expect(errors.map(({ message }) => message)).toEqual(['Notification created, but not for everyone', 'Print saved but its notifications were not']);
});
