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

describe('what was left after each event', () => {
  const added = { id: 'added', remainingWeightG: 1000 };
  const weighed = (remainingWeightG: number, usedWeightG: number) => ({ id: 'weighed', remainingWeightG, usedWeightG });
  const print = (usedWeightG: number, remainingWeightG: number, flags?: string[]) => ({ id: `print ${usedWeightG}`, printId: 'p', usedWeightG, remainingWeightG, ...(flags ? { flags } : {}) });
  /** Each event as [what it used, what was left]. */
  const listed = async (...events: object[]) => {
    ddbMock.on(QueryCommand).resolves({ Items: events as Record<string, unknown>[] });
    return (await service.listUsageEvents('spool-1')).map(({ usedWeightG, remainingWeightG }) => [usedWeightG, remainingWeightG]);
  };

  test('is as stored when everything arrived in order', async () => {
    expect(await listed(added, print(40, 960), weighed(950, 10), print(50, 900))).toEqual([[undefined, 1000], [40, 960], [10, 950], [50, 900]]);
  });

  test('counts a print that was reported after a later one', async () => {
    expect(await listed(added, print(30, 930), print(40, 960))).toEqual([[undefined, 1000], [30, 970], [40, 930]]);
  });

  test('a weigh-in used less than it seemed once a print from before it turns up', async () => {
    expect(await listed(added, print(42, 950, ['already_weighed']), weighed(950, 50))).toEqual([[undefined, 1000], [42, 958], [8, 950]]);
  });

  test('counts a print from before the spool was added, after that day', async () => {
    expect(await listed(print(42, 958), added, print(8, 950))).toEqual([[undefined, 1000], [42, 958], [8, 950]]);
  });

  test('leaves one the first weight already counted before it', async () => {
    const early = { ...print(42, 1000, ['already_weighed']) };
    expect(await listed(early, added)).toEqual([[42, 1000], [undefined, 1000]]);
  });

  test('never goes below nothing', async () => {
    expect(await listed({ ...added, remainingWeightG: 30 }, print(50, 0, ['ran_out']))).toEqual([[undefined, 30], [50, 0]]);
  });

  test('is left alone where an old event has no weight', async () => {
    expect(await listed({ id: 'old', usedWeightG: 5 }, weighed(700, 20))).toEqual([[5, undefined], [20, 700]]);
  });
});
