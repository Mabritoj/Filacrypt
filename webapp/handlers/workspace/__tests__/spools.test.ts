import { mockClient } from 'aws-sdk-client-mock';
import {
  DynamoDBDocumentClient,
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { handler } from '../index.js';
import { workspaceEvent, jsonBody, conditionalCheckFailed } from './helpers.js';
import { logger } from '../util/logger.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

const VALID_BODY = {
  brand: 'Prusament',
  materialType: 'PLA',
  materialName: 'Galaxy Black',
  tags: ['glitter'],
  netWeightG: 1000,
  remainingWeightG: 1000,
  filamentDiameterMm: 1.75,
  status: 'in_use',
};
const SPOOL_ITEM = {
  PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1', type: 'SPOOL',
  id: 'spool-1', workspaceId: 'ws-1', ...VALID_BODY, addedBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};
const { PK: _pk, SK: _sk, type: _type, ...SPOOL } = SPOOL_ITEM;

const collection = { pathParameters: { workspaceId: 'ws-1' } };
const single = { pathParameters: { workspaceId: 'ws-1', spoolId: 'spool-1' } };

beforeEach(() => {
  ddbMock.reset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('GET /workspaces/{workspaceId}/spools', () => {
  test('returns the spools for the workspace', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [SPOOL_ITEM] });

    const result = await handler(workspaceEvent('GET', '/workspaces/ws-1/spools', collection));

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ spools: [SPOOL] });
    expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input.ExpressionAttributeValues).toEqual({
      ':pk': 'WORKSPACE#ws-1',
      ':skPrefix': 'SPOOL#',
    });
  });

  test('returns 500 with the route message when the query throws', async () => {
    ddbMock.on(QueryCommand).rejects(new Error('boom'));

    const result = await handler(workspaceEvent('GET', '/workspaces/ws-1/spools', collection));

    expect(result.statusCode).toBe(500);
    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list spools' } });
  });
});

describe('POST /workspaces/{workspaceId}/spools', () => {
  const create = (body: unknown, opts = {}) =>
    handler(workspaceEvent('POST', '/workspaces/ws-1/spools', { ...collection, body, ...opts }));

  test('creates a spool and returns 201 with server-derived fields', async () => {
    ddbMock.on(PutCommand).resolves({});

    const result = await create(VALID_BODY);

    expect(result.statusCode).toBe(201);
    const { spool } = jsonBody(result);
    expect(spool).toMatchObject({ ...VALID_BODY, workspaceId: 'ws-1', addedBy: 'user-1' });
    expect(ddbMock.commandCalls(PutCommand)[0].args[0].input).toMatchObject({
      Item: { PK: 'WORKSPACE#ws-1', SK: `SPOOL#${spool.id}`, type: 'SPOOL', brand: 'Prusament' },
      ConditionExpression: 'attribute_not_exists(PK)',
    });
  });

  test("opens the spool's history with its starting weight", async () => {
    ddbMock.on(PutCommand).resolves({});

    const { spool } = jsonBody(await create(VALID_BODY));

    const item = ddbMock.commandCalls(PutCommand)[1].args[0].input.Item!;
    expect(item).toMatchObject({ PK: `SPOOL#${spool.id}`, type: 'USAGE_EVENT', remainingWeightG: 1000, loggedBy: 'user-1' });
    expect(item).not.toHaveProperty('usedWeightG');
  });

  test('still 201 if the history write fails -- the spool is saved -- and logs it', async () => {
    ddbMock.on(PutCommand).resolvesOnce({}).rejects(new Error('throttled'));
    const error = jest.spyOn(logger, 'error').mockImplementation(() => {});

    expect((await create(VALID_BODY)).statusCode).toBe(201);
    expect(error).toHaveBeenCalledWith(
      'Spool created but its starting weight was not added to its history',
      expect.objectContaining({ error: 'throttled' }),
    );
    error.mockRestore();
  });

  test('ignores client-supplied workspaceId and addedBy, using the path and authorizer instead', async () => {
    ddbMock.on(PutCommand).resolves({});

    const result = await create({ ...VALID_BODY, workspaceId: 'ws-attacker', addedBy: 'user-attacker' });

    expect(jsonBody(result).spool).toMatchObject({ workspaceId: 'ws-1', addedBy: 'user-1' });
    expect(ddbMock.commandCalls(PutCommand)[0].args[0].input.Item).toMatchObject({ workspaceId: 'ws-1', addedBy: 'user-1' });
  });

  test('cannot redirect the write to another workspace by sending table keys in the body', async () => {
    ddbMock.on(PutCommand).resolves({});

    const result = await create({ ...VALID_BODY, PK: 'WORKSPACE#ws-victim', SK: 'SPOOL#planted', type: 'WORKSPACE' });

    expect(result.statusCode).toBe(201);
    const item = ddbMock.commandCalls(PutCommand)[0].args[0].input.Item!;
    expect(item.PK).toBe('WORKSPACE#ws-1');
    expect(item.SK).toBe(`SPOOL#${jsonBody(result).spool.id}`);
    expect(item.type).toBe('SPOOL');
  });

  test('stores only known spool fields, dropping anything else in the body', async () => {
    ddbMock.on(PutCommand).resolves({});
    const tag = { uid: '04A1', standard: 'ISO15693', writeProtection: 'none', healthy: true };

    const result = await create({ ...VALID_BODY, colorHex: '#000000', tag, id: 'chosen-id', createdAt: 'then', isAdmin: true });

    const item = ddbMock.commandCalls(PutCommand)[0].args[0].input.Item!;
    expect(item).toMatchObject({ colorHex: '#000000', tag });
    expect(item).not.toHaveProperty('isAdmin');
    expect(item.id).not.toBe('chosen-id');
    expect(item.createdAt).not.toBe('then');
    expect(jsonBody(result).spool).not.toHaveProperty('isAdmin');
  });

  test.each([
    ['brand', { ...VALID_BODY, brand: undefined }, 'brand is required'],
    ['materialType', { ...VALID_BODY, materialType: undefined }, 'materialType is required'],
    ['materialName', { ...VALID_BODY, materialName: undefined }, 'materialName is required'],
    ['status', { ...VALID_BODY, status: '' }, 'status is required'],
    ['netWeightG', { ...VALID_BODY, netWeightG: 'not-a-number' }, 'netWeightG is required and must be a number'],
    ['remainingWeightG', { ...VALID_BODY, remainingWeightG: 'x' }, 'remainingWeightG is required and must be a number'],
    ['filamentDiameterMm', { ...VALID_BODY, filamentDiameterMm: 'x' }, 'filamentDiameterMm is required and must be a number'],
    ['tags', { ...VALID_BODY, tags: 'not-an-array' }, 'tags is required and must be an array'],
  ])('returns 400 without writing when %s is missing or invalid', async (_field, body, message) => {
    const result = await create(body);

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message } });
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  test('returns 400 for invalid JSON', async () => {
    const result = await create(undefined, { rawBody: '{not json' });

    expect(result.statusCode).toBe(400);
  });

  test('returns 400, not 500, for a JSON body that is not an object', async () => {
    const result = await create(undefined, { rawBody: 'null' });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Request body must be a JSON object' } });
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });
});

describe('GET /workspaces/{workspaceId}/spools/{spoolId}', () => {
  test('returns the spool, read under this workspace', async () => {
    ddbMock.on(GetCommand).resolves({ Item: SPOOL_ITEM });

    const result = await handler(workspaceEvent('GET', '/workspaces/ws-1/spools/spool-1', single));

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ spool: SPOOL });
    expect(ddbMock.commandCalls(GetCommand)[0].args[0].input.Key).toEqual({ PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1' });
  });

  test('returns 404 when the spool does not exist in this workspace', async () => {
    ddbMock.on(GetCommand).resolves({});

    const result = await handler(workspaceEvent('GET', '/workspaces/ws-1/spools/spool-1', single));

    expect(result.statusCode).toBe(404);
    expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'Spool not found' } });
  });
});

describe('PATCH /workspaces/{workspaceId}/spools/{spoolId}', () => {
  const update = (body: unknown, opts = {}) =>
    handler(workspaceEvent('PATCH', '/workspaces/ws-1/spools/spool-1', { ...single, body, ...opts }));
  const writtenKeys = () =>
    Object.values(ddbMock.commandCalls(UpdateCommand)[0].args[0].input.ExpressionAttributeNames!);

  test('writes the given fields, bumps updatedAt, and returns the updated spool', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: SPOOL_ITEM });

    const result = await update({ brand: 'New Brand' });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ spool: { ...SPOOL, brand: 'New Brand', updatedAt: expect.any(String) } });
    expect(jsonBody(result).spool.updatedAt).not.toBe(SPOOL.updatedAt);
    expect(writtenKeys()).toEqual(['brand', 'updatedAt']);
  });

  test('adds a weight change to the history, logged by the caller', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: SPOOL_ITEM });
    ddbMock.on(PutCommand).resolves({});

    const result = await update({ remainingWeightG: 958 }, { userId: 'user-2' });

    expect(jsonBody(result).spool.remainingWeightG).toBe(958);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(1);
    expect(ddbMock.commandCalls(PutCommand)[0].args[0].input.Item).toMatchObject({
      PK: 'SPOOL#spool-1',
      type: 'USAGE_EVENT',
      workspaceId: 'ws-1',
      remainingWeightG: 958,
      usedWeightG: 42,
      loggedBy: 'user-2',
    });
  });

  test.each([
    ['other fields change', { brand: 'New Brand' }],
    ['the same weight is saved again', { remainingWeightG: 1000 }],
  ])('leaves the history alone when %s', async (_case, body) => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: SPOOL_ITEM });

    expect((await update(body)).statusCode).toBe(200);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  test("adds nothing to the history of a spool that isn't in this workspace", async () => {
    ddbMock.on(UpdateCommand).rejects(conditionalCheckFailed());

    expect((await update({ remainingWeightG: 10 })).statusCode).toBe(404);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  test('still 200 if the history write fails -- the weight is saved -- and logs it', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: SPOOL_ITEM });
    ddbMock.on(PutCommand).rejects(new Error('throttled'));
    const error = jest.spyOn(logger, 'error').mockImplementation(() => {});

    const result = await update({ remainingWeightG: 958 });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result).spool.remainingWeightG).toBe(958);
    expect(error).toHaveBeenCalledWith(
      'Spool weight saved but not added to its history',
      expect.objectContaining({ spoolId: 'spool-1', error: 'throttled' }),
    );
    error.mockRestore();
  });

  test('null clears an optional field', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { ...SPOOL_ITEM, vendor: 'Prusa' } });

    const result = await update({ vendor: null });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result).spool).not.toHaveProperty('vendor');
  });

  test('forwards certifications', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: SPOOL_ITEM });

    await update({ certifications: ['UL'] });

    expect(writtenKeys()).toContain('certifications');
  });

  test.each(['loadedInPrinterId', 'loadedInSlot'])('refuses %s, which only loading and unloading may set', async (field) => {
    expect((await update({ [field]: field === 'loadedInSlot' ? 2 : 'printer-1' })).statusCode).toBe(400);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('returns 404 when the spool does not exist', async () => {
    ddbMock.on(UpdateCommand).rejects(conditionalCheckFailed());

    const result = await update({ brand: 'New Brand' });

    expect(result.statusCode).toBe(404);
  });

  test.each([
    [{ netWeightG: 'heavy' }, 'netWeightG must be a number'],
    [{ brand: 5 }, 'brand must be a string'],
    [{ tags: 'glitter' }, 'tags must be an array of strings'],
  ])('returns 400 without writing for %j', async (body, message) => {
    const result = await update(body);

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message } });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test.each(['notAllowed', 'id', 'workspaceId', 'addedBy', 'createdAt', 'updatedAt', 'tag', 'PK'])(
    'returns 400 without writing for the unrecognized or server-owned field %s',
    async (key) => {
      const result = await update({ brand: 'New Brand', [key]: 'x' });

      expect(result.statusCode).toBe(400);
      expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: `Unrecognized field: ${key}` } });
      expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
    },
  );

  test('returns 400 when the request body is not valid JSON', async () => {
    const result = await update(undefined, { rawBody: '{not-json' });

    expect(result.statusCode).toBe(400);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('returns 400, not 500, for a JSON body that is not an object', async () => {
    const result = await update(undefined, { rawBody: 'null' });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result).error.message).toBe('Request body must be a JSON object');
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});

describe('DELETE /workspaces/{workspaceId}/spools/{spoolId}', () => {
  test('returns 204 on success', async () => {
    ddbMock.on(DeleteCommand).resolves({});

    const result = await handler(workspaceEvent('DELETE', '/workspaces/ws-1/spools/spool-1', single));

    expect(result.statusCode).toBe(204);
    expect(result.body).toBeUndefined();
    expect(ddbMock.commandCalls(DeleteCommand)[0].args[0].input.Key).toEqual({ PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1' });
  });

  test('returns 404 when the spool does not exist', async () => {
    ddbMock.on(DeleteCommand).rejects(conditionalCheckFailed());

    const result = await handler(workspaceEvent('DELETE', '/workspaces/ws-1/spools/spool-1', single));

    expect(result.statusCode).toBe(404);
  });

  describe('usage history', () => {
    const del = () => handler(workspaceEvent('DELETE', '/workspaces/ws-1/spools/spool-1', single));
    const EVENTS = [
      { PK: 'SPOOL#spool-1', SK: 'EVENT#1' },
      { PK: 'SPOOL#spool-1', SK: 'EVENT#2' },
    ];

    test('deletes the spool, then every usage event under it', async () => {
      ddbMock.on(DeleteCommand).resolves({});
      ddbMock.on(QueryCommand).resolves({ Items: EVENTS });
      ddbMock.on(BatchWriteCommand).resolves({});

      const result = await del();

      expect(result.statusCode).toBe(204);
      expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input).toMatchObject({
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': 'SPOOL#spool-1' },
      });
      expect(ddbMock.commandCalls(BatchWriteCommand)[0].args[0].input.RequestItems!['test-table']).toEqual(
        EVENTS.map((key) => ({ DeleteRequest: { Key: key } })),
      );
      // The spool's own (workspace-scoped, conditional) delete goes first.
      const order = ddbMock.calls().map((call) => call.args[0].constructor.name);
      expect(order.indexOf('DeleteCommand')).toBeLessThan(order.indexOf('QueryCommand'));
    });

    test('touches no usage events when the spool is not in this workspace', async () => {
      ddbMock.on(DeleteCommand).rejects(conditionalCheckFailed());

      const result = await del();

      expect(result.statusCode).toBe(404);
      expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(0);
      expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(0);
    });

    test('a spool with no usage history needs no batch write', async () => {
      ddbMock.on(DeleteCommand).resolves({});
      ddbMock.on(QueryCommand).resolves({ Items: [] });

      expect((await del()).statusCode).toBe(204);
      expect(ddbMock.commandCalls(BatchWriteCommand)).toHaveLength(0);
    });

    test('still 204 if the history cleanup fails -- the spool is gone -- and logs it for cleanup', async () => {
      ddbMock.on(DeleteCommand).resolves({});
      ddbMock.on(QueryCommand).rejects(new Error('throttled'));
      const error = jest.spyOn(logger, 'error').mockImplementation(() => {});

      const result = await del();

      expect(result.statusCode).toBe(204);
      expect(error).toHaveBeenCalledWith(
        'Spool deleted but its usage events were not -- manual cleanup needed',
        expect.objectContaining({ workspaceId: 'ws-1', spoolId: 'spool-1', error: 'throttled' }),
      );
      error.mockRestore();
    });
  });
});

describe('GET /workspaces/{workspaceId}/spools/{spoolId}/usage', () => {
  const usage = () => handler(workspaceEvent('GET', '/workspaces/ws-1/spools/spool-1/usage', single));

  test('returns 404 without reading usage events when the spool is not in this workspace', async () => {
    ddbMock.on(GetCommand).resolves({});

    const result = await usage();

    expect(result.statusCode).toBe(404);
    expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'Spool not found' } });
    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(0);
  });

  test('returns usage events once the spool is confirmed to belong to the workspace', async () => {
    ddbMock.on(GetCommand).resolves({ Item: SPOOL_ITEM });
    ddbMock.on(QueryCommand).resolves({ Items: [{ PK: 'SPOOL#spool-1', SK: 'EVENT#1', id: 'usage-1' }] });

    const result = await usage();

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ usageEvents: [{ id: 'usage-1' }] });
    expect(ddbMock.commandCalls(GetCommand)[0].args[0].input.Key).toEqual({ PK: 'WORKSPACE#ws-1', SK: 'SPOOL#spool-1' });
    expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input.ExpressionAttributeValues).toMatchObject({ ':pk': 'SPOOL#spool-1' });
  });

  test('returns an empty array, not a 404, when the spool has no usage events', async () => {
    ddbMock.on(GetCommand).resolves({ Item: SPOOL_ITEM });
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const result = await usage();

    expect(jsonBody(result)).toEqual({ usageEvents: [] });
  });

  test('returns 500 with the route message when the usage query throws', async () => {
    ddbMock.on(GetCommand).resolves({ Item: SPOOL_ITEM });
    ddbMock.on(QueryCommand).rejects(new Error('boom'));

    const result = await usage();

    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list usage events' } });
  });
});
