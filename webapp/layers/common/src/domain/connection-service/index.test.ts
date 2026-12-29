import { parseInput } from 'input-validation';
import { createFakeTable, type FakeTable } from '../../../test/fakeTable.js';
import { ConnectionService, connectionSchema, connectionUpdateSchema, printerReportSchema } from './index.js';

const CORE = { id: 'core-1', name: 'CORE One', slotCount: 1, slotWord: 'slot' as const };
const MMU = { id: 'mmu-7', name: 'MK3.9 in the shed', slotCount: 5, slotWord: 'slot' as const };
const PRINTERS = new Set(['printer-1', 'printer-2']);

let table: FakeTable;
let service: ConnectionService;

beforeEach(() => {
  table = createFakeTable();
  service = new ConnectionService({ table });
});

const connect = () => service.createConnection('ws-1', { name: 'Workshop' }, 'user-1');
/** A connection that reported both printers. */
async function reported() {
  const { connection } = await connect();
  await service.reportPrinters('ws-1', connection.id, { printers: [CORE, MMU] }, PRINTERS);
  return connection.id;
}
const match = (id: string, printers: { id: string; printerId: string | null }[]) => service.updateConnection('ws-1', id, { printers }, PRINTERS);

describe('the key', () => {
  test('is given once, and only its hash is stored', async () => {
    const { connection, key } = await connect();

    expect(key).toMatch(/^filacrypt_[0-9a-f-]{36}_[0-9a-f]{64}$/);
    expect(connection).toEqual({ id: expect.any(String), workspaceId: 'ws-1', name: 'Workshop', createdBy: 'user-1', createdAt: expect.any(String), printers: [] });
    expect(JSON.stringify(table.items())).not.toContain(key.split('_')[2]);
    expect(JSON.stringify(await service.listConnections('ws-1', PRINTERS))).not.toMatch(/hash/i);
  });

  test('says whose it is, in its own workspace only', async () => {
    const { connection, key } = await connect();

    expect(await service.verifyKey('ws-1', `Bearer ${key}`)).toEqual({ id: connection.id, name: 'Workshop' });
    expect(await service.verifyKey('ws-2', `Bearer ${key}`)).toBeNull();
  });

  test('is refused when it is wrong, malformed or disconnected', async () => {
    const { connection, key } = await connect();
    const wrong = key.slice(0, -1) + (key.endsWith('0') ? '1' : '0');

    expect(await service.verifyKey('ws-1', `Bearer ${wrong}`)).toBeNull();
    expect(await service.verifyKey('ws-1', `Bearer ${key}0`)).toBeNull();
    expect(await service.verifyKey('ws-1', 'Bearer filacrypt_')).toBeNull();
    await service.deleteConnection('ws-1', connection.id);
    expect(await service.verifyKey('ws-1', `Bearer ${key}`)).toBeNull();
  });

  test('is never logged', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const { key } = await connect();
    await service.verifyKey('ws-1', `Bearer ${key}`);

    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(key.split('_')[2]);
    log.mockRestore();
  });
});

describe('matching printers', () => {
  test('a reported printer waits until someone matches it or leaves it out', async () => {
    const id = await reported();
    expect(await service.matchPrinter('ws-1', id, 'core-1')).toEqual({ status: 'waiting', ...CORE });

    const { printers } = await match(id, [{ id: 'core-1', printerId: 'printer-1' }, { id: 'mmu-7', printerId: null }]);

    expect(printers).toEqual([{ ...CORE, status: 'matched', printerId: 'printer-1' }, { ...MMU, status: 'left_out' }]);
    expect(await service.matchPrinter('ws-1', id, 'core-1')).toEqual({ status: 'matched', printerId: 'printer-1' });
    expect(await service.matchPrinter('ws-1', id, 'mmu-7')).toEqual({ status: 'left_out' });
  });

  test('a match stays when the connection reports again, also after leaving a printer out of a report', async () => {
    const id = await reported();
    await match(id, [{ id: 'core-1', printerId: 'printer-1' }]);

    await service.reportPrinters('ws-1', id, { printers: [MMU] }, PRINTERS);
    expect(await service.matchPrinter('ws-1', id, 'core-1')).toEqual({ status: 'matched', printerId: 'printer-1' });

    expect(await service.reportPrinters('ws-1', id, { printers: [{ ...CORE, name: 'Renamed' }] }, PRINTERS)).toEqual([
      { ...CORE, name: 'Renamed', status: 'matched', printerId: 'printer-1' },
    ]);
  });

  test('a printer that was removed from the workspace is left out, and can be matched again', async () => {
    const id = await reported();
    await match(id, [{ id: 'core-1', printerId: 'printer-1' }]);

    const [connection] = await service.listConnections('ws-1', new Set(['printer-2']));
    expect(connection.printers[0]).toEqual({ ...CORE, status: 'left_out' });
    const again = await service.updateConnection('ws-1', id, { printers: [{ id: 'core-1', printerId: 'printer-2' }] }, new Set(['printer-2']));
    expect(again.printers[0]).toMatchObject({ status: 'matched', printerId: 'printer-2' });
  });

  test('refuses two for one, a printer that is not here and one it never reported', async () => {
    const id = await reported();
    await match(id, [{ id: 'core-1', printerId: 'printer-1' }]);

    await expect(match(id, [{ id: 'mmu-7', printerId: 'printer-1' }])).rejects.toMatchObject({ statusCode: 400 });
    await expect(match(id, [{ id: 'mmu-7', printerId: 'printer-9' }])).rejects.toMatchObject({ statusCode: 404, message: 'Printer not found' });
    await expect(match(id, [{ id: 'other', printerId: null }])).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.matchPrinter('ws-1', id, 'other')).rejects.toMatchObject({ statusCode: 404, message: 'Report this printer first' });
  });

  test('two people matching at the same moment both count', async () => {
    const id = await reported();
    const update = table.update.bind(table);
    jest.spyOn(table, 'update').mockImplementationOnce(async (params) => {
      await match(id, [{ id: 'mmu-7', printerId: 'printer-2' }]);
      return update(params);
    });

    const { printers } = await match(id, [{ id: 'core-1', printerId: 'printer-1' }]);

    expect(printers.map(({ printerId }) => printerId)).toEqual(['printer-1', 'printer-2']);
  });
});

test('using a connection writes down when, and never brings back a deleted one', async () => {
  const { connection } = await connect();
  await service.markUsed('ws-1', connection.id);
  expect((await service.listConnections('ws-1', PRINTERS))[0].lastUsedAt).toEqual(expect.any(String));

  await service.deleteConnection('ws-1', connection.id);

  await expect(service.markUsed('ws-1', connection.id)).rejects.toMatchObject({ statusCode: 404 });
  await expect(service.deleteConnection('ws-1', connection.id)).rejects.toMatchObject({ statusCode: 404 });
  await expect(service.updateConnection('ws-1', connection.id, { name: 'x' }, PRINTERS)).rejects.toMatchObject({ statusCode: 404 });
  expect(table.items()).toEqual([]);
});

test('renames a connection', async () => {
  const id = await reported();
  expect(await service.updateConnection('ws-1', id, { name: 'Garage' }, PRINTERS)).toMatchObject({ name: 'Garage', printers: [{ status: 'waiting' }, {}] });
});

test('checks what is sent', () => {
  expect(() => parseInput(connectionSchema, { name: ' ', secretHash: 'x' })).toThrow("name can't be blank; secretHash isn't a known field");
  expect(() => parseInput(connectionUpdateSchema, { printers: [{ id: 'core-1' }] })).toThrow('printers.0.printerId is required');
  expect(() => parseInput(printerReportSchema, { printers: [CORE, CORE] })).toThrow('printers names a printer more than once');
  expect(() => parseInput(printerReportSchema, { printers: [{ ...CORE, slotCount: 17 }] })).toThrow('printers.0.slotCount can be at most 16');
});
