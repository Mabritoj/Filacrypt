import { mockClient } from 'aws-sdk-client-mock';
import {
  DynamoDBDocumentClient,
  BatchWriteCommand,
  TransactWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { getMainTable, isConditionalCheckFailed, transactionCancellationCodes } from './index.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const table = getMainTable();

beforeEach(() => ddbMock.reset());

test('get injects the table name and returns the item', async () => {
  ddbMock.on(GetCommand).resolves({ Item: { PK: 'A', SK: 'B', name: 'x' } });

  await expect(table.get({ Key: { PK: 'A', SK: 'B' } })).resolves.toEqual({ PK: 'A', SK: 'B', name: 'x' });
  expect(ddbMock.commandCalls(GetCommand)[0].args[0].input).toEqual({
    TableName: 'test-table',
    Key: { PK: 'A', SK: 'B' },
  });
});

test('get returns undefined for a missing key', async () => {
  ddbMock.on(GetCommand).resolves({});

  await expect(table.get({ Key: { PK: 'A', SK: 'B' } })).resolves.toBeUndefined();
});

test('put, update and delete inject the table name; update returns Attributes', async () => {
  ddbMock.on(UpdateCommand).resolves({ Attributes: { name: 'new' } });

  await table.put({ Item: { PK: 'A', SK: 'B' }, ConditionExpression: 'attribute_not_exists(PK)' });
  await expect(
    table.update({ Key: { PK: 'A', SK: 'B' }, UpdateExpression: 'SET #n = :n', ReturnValues: 'ALL_NEW' }),
  ).resolves.toEqual({ name: 'new' });
  await table.delete({ Key: { PK: 'A', SK: 'B' } });

  expect(ddbMock.commandCalls(PutCommand)[0].args[0].input).toMatchObject({ TableName: 'test-table', Item: { PK: 'A', SK: 'B' } });
  expect(ddbMock.commandCalls(UpdateCommand)[0].args[0].input).toMatchObject({ TableName: 'test-table' });
  expect(ddbMock.commandCalls(DeleteCommand)[0].args[0].input).toEqual({ TableName: 'test-table', Key: { PK: 'A', SK: 'B' } });
});

test('query follows LastEvaluatedKey to exhaustion', async () => {
  ddbMock
    .on(QueryCommand)
    .resolvesOnce({ Items: [{ id: 1 }], LastEvaluatedKey: { PK: 'p' } })
    .resolvesOnce({ Items: [{ id: 2 }] });

  await expect(table.query({ KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': 'X' } })).resolves.toEqual([
    { id: 1 },
    { id: 2 },
  ]);
  expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input.TableName).toBe('test-table');
});

test('isConditionalCheckFailed recognises only the conditional-check error', () => {
  expect(isConditionalCheckFailed(Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }))).toBe(true);
  expect(isConditionalCheckFailed(new Error('x'))).toBe(false);
  expect(isConditionalCheckFailed(undefined)).toBe(false);
});

test('transactWrite injects the table name into every operation', async () => {
  ddbMock.on(TransactWriteCommand).resolves({});

  await table.transactWrite([
    { Put: { Item: { PK: 'A', SK: 'B' }, ConditionExpression: 'attribute_not_exists(PK)' } },
    { Update: { Key: { PK: 'A', SK: 'C' }, UpdateExpression: 'SET x = :x', ExpressionAttributeValues: { ':x': 1 } } },
  ]);

  expect(ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems).toEqual([
    { Put: { TableName: 'test-table', Item: { PK: 'A', SK: 'B' }, ConditionExpression: 'attribute_not_exists(PK)' } },
    { Update: { TableName: 'test-table', Key: { PK: 'A', SK: 'C' }, UpdateExpression: 'SET x = :x', ExpressionAttributeValues: { ':x': 1 } } },
  ]);
});

describe('batchDelete', () => {
  const keys = (n: number) => Array.from({ length: n }, (_, i) => ({ PK: 'W', SK: `S#${i}` }));

  test('deletes in chunks of 25, keys only', async () => {
    ddbMock.on(BatchWriteCommand).resolves({});

    await table.batchDelete([...keys(26).map((k) => ({ ...k, extra: 'ignored' }))]);

    const calls = ddbMock.commandCalls(BatchWriteCommand);
    expect(calls).toHaveLength(2);
    expect(calls[0].args[0].input.RequestItems!['test-table']).toHaveLength(25);
    expect(calls[1].args[0].input.RequestItems!['test-table']).toEqual([{ DeleteRequest: { Key: { PK: 'W', SK: 'S#25' } } }]);
  });

  test('retries unprocessed items until they clear', async () => {
    ddbMock
      .on(BatchWriteCommand)
      .resolvesOnce({ UnprocessedItems: { 'test-table': [{ DeleteRequest: { Key: { PK: 'W', SK: 'S#0' } } }] } })
      .resolves({});

    await table.batchDelete(keys(2));

    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(2);
    expect(ddbMock.commandCalls(BatchWriteCommand)[1].args[0].input.RequestItems!['test-table']).toEqual([
      { DeleteRequest: { Key: { PK: 'W', SK: 'S#0' } } },
    ]);
  });

  test('throws when items stay unprocessed after 5 attempts', async () => {
    ddbMock.on(BatchWriteCommand).resolves({
      UnprocessedItems: { 'test-table': [{ DeleteRequest: { Key: { PK: 'W', SK: 'S#0' } } }] },
    });

    await expect(table.batchDelete(keys(1))).rejects.toThrow(/still unprocessed after 5 retries/);
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(5);
  });

  test('does nothing for no keys', async () => {
    await table.batchDelete([]);
    expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(0);
  });
});

test('transactionCancellationCodes lists per-operation codes', () => {
  const err = Object.assign(new Error('cancelled'), {
    name: 'TransactionCanceledException',
    CancellationReasons: [{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }, {}],
  });

  expect(transactionCancellationCodes(err)).toEqual(['None', 'ConditionalCheckFailed', undefined]);
  expect(transactionCancellationCodes(new Error('x'))).toEqual([]);
});
