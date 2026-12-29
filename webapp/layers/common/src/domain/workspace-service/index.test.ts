import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { config } from 'env-config';
import { parseInput } from 'input-validation';
import { WorkspaceService, workspaceSettingsSchema } from './index.js';

const service = new WorkspaceService();

const ddbMock = mockClient(DynamoDBDocumentClient);

beforeEach(() => ddbMock.reset());

test('getWorkspace returns null when the item does not exist', async () => {
  ddbMock.on(GetCommand).resolves({ Item: undefined });

  const result = await service.getWorkspace('ws-missing');

  expect(result).toBeNull();
});

test('getWorkspace strips internal keys and returns the workspace', async () => {
  ddbMock.on(GetCommand).resolves({
    Item: {
      PK: 'WORKSPACE#ws-1', SK: 'METADATA', type: 'WORKSPACE',
      id: 'ws-1', name: 'My Workspace', ownerId: 'user-1',
      lowStockThresholdG: 150, defaultDiameterMm: 1.75, defaultEmptySpoolWeightG: 200,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  });

  const result = await service.getWorkspace('ws-1');

  expect(result).toEqual({
    id: 'ws-1', name: 'My Workspace', ownerId: 'user-1',
    lowStockThresholdG: 150, defaultDiameterMm: 1.75, defaultEmptySpoolWeightG: 200,
    defaultPrinterId: undefined,
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  expect(ddbMock.commandCalls(GetCommand)[0].args[0].input).toMatchObject({
    TableName: config.tableName,
    Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' },
  });
});

test('getWorkspace backfills missing default-setting fields', async () => {
  ddbMock.on(GetCommand).resolves({
    Item: {
      PK: 'WORKSPACE#ws-old', SK: 'METADATA', type: 'WORKSPACE',
      id: 'ws-old', name: 'Old Workspace', ownerId: 'user-1',
      createdAt: '2025-01-01T00:00:00.000Z',
    },
  });

  const result = await service.getWorkspace('ws-old');

  expect(result).toMatchObject({
    lowStockThresholdG: 200,
    defaultDiameterMm: 1.75,
    defaultEmptySpoolWeightG: 215,
  });
});

test('updateWorkspace returns null when the workspace does not exist', async () => {
  const conditionalError = Object.assign(new Error('conditional check failed'), {
    name: 'ConditionalCheckFailedException',
  });
  ddbMock.on(UpdateCommand).rejects(conditionalError);

  const result = await service.updateWorkspace('ws-missing', { lowStockThresholdG: 100 });

  expect(result).toBeNull();
});

test('updateWorkspace applies a partial update and returns the merged result', async () => {
  ddbMock.on(UpdateCommand).resolves({
    Attributes: {
      PK: 'WORKSPACE#ws-1', SK: 'METADATA', type: 'WORKSPACE',
      id: 'ws-1', name: 'My Workspace', ownerId: 'user-1',
      lowStockThresholdG: 100, defaultDiameterMm: 1.75, defaultEmptySpoolWeightG: 215,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  });

  const result = await service.updateWorkspace('ws-1', { lowStockThresholdG: 100 });

  expect(result?.lowStockThresholdG).toBe(100);
  const call = ddbMock.commandCalls(UpdateCommand)[0];
  expect(call.args[0].input).toMatchObject({
    TableName: config.tableName,
    Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' },
    ConditionExpression: 'attribute_exists(PK)',
    ReturnValues: 'ALL_NEW',
  });
});

test('updateWorkspace with nothing to change reads instead of writing', async () => {
  ddbMock.on(GetCommand).resolves({ Item: { id: 'ws-1', name: 'My Workspace' } });

  const result = await service.updateWorkspace('ws-1', {});

  expect(result).toMatchObject({ id: 'ws-1', lowStockThresholdG: 200 });
  expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
});

describe('settings input', () => {
  test('keeps the settings, any of them', () => {
    const settings = { lowStockThresholdG: 0, defaultDiameterMm: 1.75, defaultEmptySpoolWeightG: 215, defaultPrinterId: 'p1' };
    expect(parseInput(workspaceSettingsSchema, settings)).toEqual(settings);
    expect(parseInput(workspaceSettingsSchema, {})).toEqual({});
  });

  test.each([
    [{ lowStockThresholdG: 'x' }, 'lowStockThresholdG must be a number'],
    [{ lowStockThresholdG: null }, 'lowStockThresholdG must be a number'],
    [{ lowStockThresholdG: -1 }, 'lowStockThresholdG must be at least 0'],
    [{ lowStockThresholdG: 25_001 }, 'lowStockThresholdG can be at most 25000'],
    [{ defaultDiameterMm: 0 }, 'defaultDiameterMm must be above 0'],
    [{ defaultEmptySpoolWeightG: 5001 }, 'defaultEmptySpoolWeightG can be at most 5000'],
    [{ defaultPrinterId: 'a#b' }, "defaultPrinterId isn't in the right format"],
    [{ name: 'x', ownerId: 'x' }, "name isn't a known field; ownerId isn't a known field"],
  ])('%j is a 400', (settings, message) => {
    expect(() => parseInput(workspaceSettingsSchema, settings)).toThrow(expect.objectContaining({ statusCode: 400, message }));
  });
});
