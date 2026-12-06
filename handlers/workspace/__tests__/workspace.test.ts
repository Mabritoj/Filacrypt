import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { handler } from '../index.js';
import { workspaceEvent, jsonBody, conditionalCheckFailed } from './helpers.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const WORKSPACE_ITEM = { PK: 'WORKSPACE#ws-1', SK: 'METADATA', type: 'WORKSPACE', id: 'ws-1', name: 'My Workspace' };
const PERMISSIONS = { create: false, read: true, update: false, delete: false };

const get = (opts?: Parameters<typeof workspaceEvent>[2]) =>
  handler(workspaceEvent('GET', '/workspaces/ws-1', { pathParameters: { workspaceId: 'ws-1' }, ...opts }));
const patch = (body: unknown, opts?: Parameters<typeof workspaceEvent>[2]) =>
  handler(workspaceEvent('PATCH', '/workspaces/ws-1', { pathParameters: { workspaceId: 'ws-1' }, body, ...opts }));

/** Answers the workspace read and the caller's membership read by key. */
function mockReads(workspace: Record<string, unknown> | undefined, member: Record<string, unknown> | undefined) {
  ddbMock.on(GetCommand, { Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' } }).resolves({ Item: workspace });
  ddbMock.on(GetCommand, { Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' } }).resolves({ Item: member });
}

beforeEach(() => {
  ddbMock.reset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('GET /workspaces/{workspaceId}', () => {
  test('returns 404 when the workspace does not exist', async () => {
    mockReads(undefined, { role: 'owner' });

    const result = await get();

    expect(result.statusCode).toBe(404);
    expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'Workspace not found' } });
  });

  test('returns the workspace with defaults, callerRole from the authorizer and permissions from the membership', async () => {
    mockReads(WORKSPACE_ITEM, { role: 'member', filamentPermissions: PERMISSIONS });

    const result = await get();

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({
      workspace: {
        id: 'ws-1',
        name: 'My Workspace',
        lowStockThresholdG: 200,
        defaultDiameterMm: 1.75,
        defaultEmptySpoolWeightG: 215,
        callerRole: 'owner', // from the authorizer context, not the membership read
        callerFilamentPermissions: PERMISSIONS,
      },
    });
  });

  test('every response carries the correlation id header', async () => {
    mockReads(WORKSPACE_ITEM, undefined);

    const result = await get();

    expect(result.headers?.['X-Correlation-Id']).toEqual(expect.any(String));
  });

  test('returns 500 with the route message, not the internal error, when DynamoDB fails', async () => {
    ddbMock.on(GetCommand).rejects(new Error('ResourceNotFoundException: table prod-secret'));

    const result = await get();

    expect(result.statusCode).toBe(500);
    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load workspace' } });
  });
});

describe('PATCH /workspaces/{workspaceId}', () => {
  test('writes the given settings and returns the updated workspace with caller fields', async () => {
    mockReads(undefined, { role: 'owner' });
    ddbMock.on(UpdateCommand).resolves({ Attributes: { ...WORKSPACE_ITEM, lowStockThresholdG: 100 } });

    const result = await patch({ lowStockThresholdG: 100 });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result).workspace).toMatchObject({ id: 'ws-1', lowStockThresholdG: 100, callerRole: 'owner' });
    const input = ddbMock.commandCalls(UpdateCommand)[0].args[0].input;
    expect(Object.values(input.ExpressionAttributeNames!)).toEqual(['lowStockThresholdG']);
    expect(input.Key).toEqual({ PK: 'WORKSPACE#ws-1', SK: 'METADATA' });
  });

  test('returns 404 when the workspace does not exist', async () => {
    mockReads(undefined, undefined);
    ddbMock.on(UpdateCommand).rejects(conditionalCheckFailed());

    const result = await patch({ lowStockThresholdG: 100 });

    expect(result.statusCode).toBe(404);
  });

  test('returns 400 and writes nothing when a field has the wrong type', async () => {
    const result = await patch({ lowStockThresholdG: 'not-a-number' });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'lowStockThresholdG must be a number' } });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('returns 400 and writes nothing for an unrecognized field', async () => {
    const result = await patch({ lowStockThresholdG: 100, notAllowed: 'x' });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Unrecognized field: notAllowed' } });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('returns 400 for a body that is not valid JSON', async () => {
    const result = await handler(
      workspaceEvent('PATCH', '/workspaces/ws-1', { pathParameters: { workspaceId: 'ws-1' }, rawBody: '{not json' }),
    );

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON' } });
  });
});

test('returns 405 for an unsupported method on a workspace', async () => {
  const result = await handler(workspaceEvent('DELETE', '/workspaces/ws-1', { pathParameters: { workspaceId: 'ws-1' } }));

  expect(result.statusCode).toBe(405);
  expect(jsonBody(result)).toEqual({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
});
