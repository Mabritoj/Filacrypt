import { mockClient } from 'aws-sdk-client-mock';
import { BatchWriteCommand, DynamoDBDocumentClient, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { config } from 'env-config';
import { UsageService } from './index.js';

const service = new UsageService();

const ddbMock = mockClient(DynamoDBDocumentClient);

beforeEach(() => ddbMock.reset());

test('queries by spool PK and EVENT# prefix, strips internal keys', async () => {
  ddbMock.on(QueryCommand).resolves({
    Items: [
      {
        PK: 'SPOOL#spool-1', SK: 'EVENT#2026-01-01T00:00:00.000Z#usage-1', type: 'USAGE_EVENT',
        id: 'usage-1', spoolId: 'spool-1', workspaceId: 'ws-1', printJobName: 'Benchy',
        usedWeightG: 42, loggedBy: 'user-1', occurredAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  });

  const result = await service.listUsageEvents('spool-1');

  expect(result).toHaveLength(1);
  expect(result[0]).not.toHaveProperty('PK');
  expect(result[0].id).toBe('usage-1');
  const call = ddbMock.commandCalls(QueryCommand)[0];
  expect(call.args[0].input).toMatchObject({
    TableName: config.tableName,
    KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
    ExpressionAttributeValues: { ':pk': 'SPOOL#spool-1', ':skPrefix': 'EVENT#' },
  });
});

test('returns an empty array when there are none', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: undefined });

  const result = await service.listUsageEvents('spool-1');

  expect(result).toEqual([]);
});

describe('recordWeight', () => {
  const record = { workspaceId: 'ws-1', spoolId: 'spool-1', loggedBy: 'user-1' };
  const written = () => ddbMock.commandCalls(PutCommand)[0].args[0].input.Item!;

  beforeEach(() => ddbMock.on(PutCommand).resolves({}));

  test("stores the new weight and what was used, under the spool's history", async () => {
    const event = await service.recordWeight({ ...record, previousWeightG: 890, remainingWeightG: 848 });

    expect(event).toMatchObject({ ...record, remainingWeightG: 848, usedWeightG: 42 });
    expect(event).not.toHaveProperty('PK');
    expect(written()).toEqual({
      ...event,
      PK: 'SPOOL#spool-1',
      SK: `EVENT#${event.occurredAt}#${event.id}`,
      type: 'USAGE_EVENT',
    });
  });

  test('a weight that went up is a negative amount used', async () => {
    const event = await service.recordWeight({ ...record, previousWeightG: 500, remainingWeightG: 890 });

    expect(event.usedWeightG).toBe(-390);
  });

  test('keeps float noise out of the amount used', async () => {
    const event = await service.recordWeight({ ...record, previousWeightG: 868.3, remainingWeightG: 700.1 });

    expect(event.usedWeightG).toBe(168.2);
  });

  test('the first record of a spool has no amount used', async () => {
    await service.recordWeight({ ...record, remainingWeightG: 1000 });

    expect(written()).toMatchObject({ remainingWeightG: 1000 });
    expect(written()).not.toHaveProperty('usedWeightG');
  });
});

describe('deleteForSpool', () => {
  test("deletes everything under the spool, and only by key", async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [{ PK: 'SPOOL#spool-1', SK: 'EVENT#1', usedWeightG: 4 }, { PK: 'SPOOL#spool-1', SK: 'EVENT#2' }],
    });
    ddbMock.on(BatchWriteCommand).resolves({});

    await service.deleteForSpool('spool-1');

    expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input.ExpressionAttributeValues).toEqual({ ':pk': 'SPOOL#spool-1' });
    expect(ddbMock.commandCalls(BatchWriteCommand)[0].args[0].input.RequestItems).toEqual({
      [config.tableName]: ['EVENT#1', 'EVENT#2'].map((SK) => ({ DeleteRequest: { Key: { PK: 'SPOOL#spool-1', SK } } })),
    });
  });

  test('writes nothing for a spool with no history', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    await service.deleteForSpool('spool-1');

    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(0);
  });
});
