import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { SpoolService } from './index.js';

const service = new SpoolService();
const searchSpools = service.searchSpools.bind(service);

const ddbMock = mockClient(DynamoDBDocumentClient);

function spool(overrides: Record<string, unknown> = {}) {
  return {
    PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1', type: 'SPOOL',
    id: 'spool-1', workspaceId: 'ws-1', brand: 'Prusament', materialType: 'PLA',
    materialName: 'Galaxy Black', tags: ['glitter'], colorHex: '#000000',
    netWeightG: 1000, remainingWeightG: 720, filamentDiameterMm: 1.75,
    status: 'in_use', storageLocation: 'Shelf A', addedBy: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => ddbMock.reset());

test('searchSpools returns a trimmed record, not the full item', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [spool()] });

  const result = await searchSpools('ws-1', {});

  expect(result).toHaveLength(1);
  expect(result[0]).toEqual({
    id: 'spool-1', brand: 'Prusament', materialType: 'PLA',
    materialName: 'Galaxy Black', colorHex: '#000000', tags: ['glitter'],
    filamentDiameterMm: 1.75, remainingWeightG: 720, netWeightG: 1000,
    status: 'in_use', storageLocation: 'Shelf A', createdAt: expect.any(String),
  });
  expect(result[0]).not.toHaveProperty('addedBy');
  expect(result[0]).not.toHaveProperty('PK');
});

test('searchSpools aliases the reserved word status in the FilterExpression', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [] });

  await searchSpools('ws-1', { status: 'stored' });

  const input = ddbMock.commandCalls(QueryCommand)[0].args[0].input;
  expect(input.FilterExpression).toContain('#status = :status');
  expect(input.ExpressionAttributeNames).toMatchObject({ '#status': 'status' });
  expect(input.ExpressionAttributeValues).toMatchObject({ ':status': 'stored' });
});

test('searchSpools pushes materialType and tag into the FilterExpression', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [] });

  await searchSpools('ws-1', { materialType: 'PETG', tag: 'silk' });

  const input = ddbMock.commandCalls(QueryCommand)[0].args[0].input;
  expect(input.FilterExpression).toContain('materialType = :materialType');
  expect(input.FilterExpression).toContain('contains(tags, :tag)');
});

test('searchSpools sends no FilterExpression when no pushdown filter is given', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [] });

  await searchSpools('ws-1', { brand: 'Prusament' });

  const input = ddbMock.commandCalls(QueryCommand)[0].args[0].input;
  expect(input.FilterExpression).toBeUndefined();
});

test('searchSpools filters by colour family in the Lambda', async () => {
  ddbMock.on(QueryCommand).resolves({
    Items: [
      spool({ id: 'black', colorHex: '#000000' }),
      spool({ id: 'red', colorHex: '#ff0000' }),
    ],
  });

  const result = await searchSpools('ws-1', { colorFamily: 'black' });

  expect(result.map((s) => s.id)).toEqual(['black']);
});

test('searchSpools matches brand, nameContains and storageLocation case-insensitively', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [spool()] });

  expect(await searchSpools('ws-1', { brand: 'prusament' })).toHaveLength(1);
  expect(await searchSpools('ws-1', { nameContains: 'galaxy' })).toHaveLength(1);
  expect(await searchSpools('ws-1', { storageLocation: 'shelf a' })).toHaveLength(1);
});

test('searchSpools matches diameter within tolerance', async () => {
  ddbMock.on(QueryCommand).resolves({
    Items: [spool({ id: 'a', filamentDiameterMm: 1.74 }), spool({ id: 'b', filamentDiameterMm: 2.85 })],
  });

  const result = await searchSpools('ws-1', { diameterMm: 1.75 });

  expect(result.map((s) => s.id)).toEqual(['a']);
});

test('searchSpools keeps spools strictly below the given low-stock threshold', async () => {
  ddbMock.on(QueryCommand).resolves({
    Items: [
      spool({ id: 'low', remainingWeightG: 150 }),
      spool({ id: 'at', remainingWeightG: 200 }),
      spool({ id: 'fine', remainingWeightG: 800 }),
    ],
  });

  const result = await searchSpools('ws-1', { lowStockOnly: true }, 200);

  expect(result.map((s) => s.id)).toEqual(['low']);
  // The threshold comes from the caller; the service reads no workspace record.
  expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
});

test('searchSpools ignores the threshold unless lowStockOnly is set', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [spool({ remainingWeightG: 10 })] });

  expect(await searchSpools('ws-1', {}, 200)).toHaveLength(1);
});

test('searchSpools refuses lowStockOnly without a threshold', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [] });

  await expect(searchSpools('ws-1', { lowStockOnly: true })).rejects.toThrow(/threshold/);
});

test('searchSpools queries the workspace partition for SPOOL# items', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [] });

  await searchSpools('ws-1', { status: 'stored' });

  expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input).toMatchObject({
    TableName: 'test-table',
    KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
    ExpressionAttributeValues: { ':pk': 'WORKSPACE#ws-1', ':skPrefix': 'SPOOL#', ':status': 'stored' },
  });
});

test('searchSpools treats a missing tags list as empty', async () => {
  const { tags: _tags, ...untagged } = spool();
  ddbMock.on(QueryCommand).resolves({ Items: [untagged] });

  expect((await searchSpools('ws-1', {}))[0].tags).toEqual([]);
});

test('searchSpools reads every page', async () => {
  ddbMock
    .on(QueryCommand)
    .resolvesOnce({ Items: [spool({ id: 'a' })], LastEvaluatedKey: { PK: 'x', SK: 'y' } })
    .resolves({ Items: [spool({ id: 'b' })] });

  const result = await searchSpools('ws-1', {});

  expect(result.map((s) => s.id)).toEqual(['a', 'b']);
});

test('summarizeSpools aggregates across all spools', async () => {
  ddbMock.on(QueryCommand).resolves({
    Items: [
      spool({ id: 'a', brand: 'Prusament', materialType: 'PLA', remainingWeightG: 100 }),
      spool({ id: 'b', brand: 'Prusament', materialType: 'PETG', remainingWeightG: 800 }),
      spool({ id: 'c', brand: 'Polymaker', materialType: 'PLA', remainingWeightG: 500 }),
    ],
  });

  const result = await service.summarizeSpools('ws-1', 200);

  expect(result).toEqual({
    spoolCount: 3,
    totalRemainingG: 1400,
    brandCount: 2,
    lowStockCount: 1,
    byMaterial: { PLA: 2, PETG: 1 },
    remainingGByMaterial: { PLA: 600, PETG: 800 },
  });
});

test('summarizeSpools counts low stock strictly below the given threshold, with no filters', async () => {
  ddbMock.on(QueryCommand).resolves({
    Items: [spool({ id: 'a', remainingWeightG: 499 }), spool({ id: 'b', remainingWeightG: 500 })],
  });

  const result = await service.summarizeSpools('ws-1', 500);

  expect(result.lowStockCount).toBe(1);
  expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input.FilterExpression).toBeUndefined();
});

test('summarizeSpools of an empty workspace is all zeros', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [] });

  await expect(service.summarizeSpools('ws-1', 200)).resolves.toEqual({
    spoolCount: 0,
    totalRemainingG: 0,
    brandCount: 0,
    lowStockCount: 0,
    byMaterial: {},
    remainingGByMaterial: {},
  });
});
