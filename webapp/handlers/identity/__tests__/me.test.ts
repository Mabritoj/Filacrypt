import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { handler } from '../index.js';
import { identityEvent, jsonBody, profileItem, userJson, callTimeline, PREFERENCES, MEMBERSHIPS_BY_USER, MEMBERS_OF_WORKSPACE } from './helpers.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

beforeEach(() => {
  ddbMock.reset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('GET /me', () => {
  test('reads the profile and the workspace list in parallel', async () => {
    const timeline = callTimeline();
    ddbMock.on(GetCommand).callsFake(timeline.timed('profile', () => ({ Item: profileItem() }), true));
    ddbMock.on(QueryCommand).callsFake(timeline.timed('workspaces', () => ({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] })));

    const result = await handler(identityEvent('GET', '/me'));

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ user: userJson(), workspaceIds: ['ws-1'] });
    expect(timeline.startedBefore('workspaces', 'profile')).toBe(1);
  });

  test('returns the profile and workspace ids for a known user', async () => {
    ddbMock.on(GetCommand).resolves({ Item: profileItem() });
    ddbMock.on(QueryCommand, MEMBERSHIPS_BY_USER).resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] });

    const result = await handler(identityEvent('GET', '/me'));

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ user: userJson(), workspaceIds: ['ws-1'] });
    expect(result.headers?.['X-Correlation-Id']).toEqual(expect.any(String));
  });

  test('returns 404 when the user has not been provisioned yet', async () => {
    ddbMock.on(GetCommand).resolves({});
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const result = await handler(identityEvent('GET', '/me'));

    expect(result.statusCode).toBe(404);
    expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'User not found' } });
  });

  test('returns 500 with the route message when the lookup throws', async () => {
    ddbMock.on(GetCommand).rejects(new Error('table prod-secret unavailable'));

    const result = await handler(identityEvent('GET', '/me'));

    expect(result.statusCode).toBe(500);
    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch current user' } });
  });
});

describe('PATCH /me', () => {
  const patch = (body: unknown, opts = {}) => handler(identityEvent('PATCH', '/me', { body, ...opts }));

  test('writes only the preferences fields and returns the updated user', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: profileItem('user-1', { preferences: { ...PREFERENCES, weightUnit: 'kg' } }) });

    const result = await patch({ preferences: { weightUnit: 'kg', unknown: 'x' }, name: 'not a preference' });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ user: { ...userJson(), preferences: { ...PREFERENCES, weightUnit: 'kg' } } });
    expect(ddbMock.commandCalls(UpdateCommand)[0].args[0].input).toMatchObject({
      Key: { PK: 'USER#user-1', SK: 'PROFILE' },
      UpdateExpression: 'SET preferences.#k0 = :v0',
      ExpressionAttributeNames: { '#k0': 'weightUnit' },
    });
  });

  test('returns 404 when the user does not exist', async () => {
    ddbMock.on(UpdateCommand).rejects(Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }));

    const result = await patch({ preferences: { weightUnit: 'kg' } });

    expect(result.statusCode).toBe(404);
    expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'User not found' } });
  });

  test('returns 400 without writing when a preference has an invalid value', async () => {
    const result = await patch({ preferences: { weightUnit: 'lb' } });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'weightUnit must be one of: g, kg' } });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('returns 400 for a malformed JSON body', async () => {
    const result = await patch(undefined, { rawBody: '{not json' });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON' } });
  });

  test.each(['null', '"dark"', '7', '[]'])('returns 400, not 500, for a JSON body that is not an object: %s', async (rawBody) => {
    const result = await patch(undefined, { rawBody });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Request body must be a JSON object' } });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('returns 500 with the route message when the update throws', async () => {
    ddbMock.on(UpdateCommand).rejects(new Error('boom'));

    const result = await patch({ preferences: { weightUnit: 'kg' } });

    expect(result.statusCode).toBe(500);
    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update user preferences' } });
  });
});

describe('GET /me/deletion-impact', () => {
  test('returns the workspaces needing a resolution', async () => {
    ddbMock.on(QueryCommand, MEMBERSHIPS_BY_USER).resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] });
    ddbMock.on(QueryCommand, MEMBERS_OF_WORKSPACE).resolves({
      Items: [
        { SK: 'MEMBER#user-1', role: 'owner' },
        { SK: 'MEMBER#user-2', role: 'member' },
      ],
    });
    ddbMock.on(GetCommand, { Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' } }).resolves({ Item: { name: 'Shop' } });
    ddbMock.on(GetCommand, { Key: { PK: 'USER#user-2', SK: 'PROFILE' } }).resolves({ Item: { name: 'Grace' } });

    const result = await handler(identityEvent('GET', '/me/deletion-impact'));

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({
      workspaces: [{ workspaceId: 'ws-1', name: 'Shop', members: [{ userId: 'user-2', name: 'Grace', role: 'member' }] }],
    });
  });

  test('returns 500 with the route message when the lookup throws', async () => {
    ddbMock.on(QueryCommand).rejects(new Error('boom'));

    const result = await handler(identityEvent('GET', '/me/deletion-impact'));

    expect(result.statusCode).toBe(500);
    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to compute deletion impact' } });
  });
});
