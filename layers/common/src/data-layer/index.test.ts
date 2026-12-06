import { mockClient } from 'aws-sdk-client-mock';
import {
  DynamoDBDocumentClient,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { getMainTable, isConditionalCheckFailed } from './index.js';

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
