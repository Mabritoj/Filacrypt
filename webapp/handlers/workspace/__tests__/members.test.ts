import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, BatchGetCommand, BatchWriteCommand, DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { handler } from '../index.js';
import { workspaceEvent, jsonBody, conditionalCheckFailed } from './helpers.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

const NO_PERMISSIONS = { create: false, read: false, update: false, delete: false };
const collection = { pathParameters: { workspaceId: 'ws-1' } };
const target = { pathParameters: { workspaceId: 'ws-1', userId: 'user-2' } };
const PROFILE_KEY = { PK: 'USER#user-2', SK: 'PROFILE' };
const MEMBER_KEY = { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-2' };

beforeEach(() => {
  ddbMock.reset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('GET /workspaces/{workspaceId}/members', () => {
  test('returns the member roster joined with profiles', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [{ PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-2', role: 'admin', joinedAt: '2026-01-01T00:00:00.000Z' }],
    });
    ddbMock.on(BatchGetCommand).resolves({ Responses: { 'test-table': [{ PK: 'USER#user-2', name: 'Grace', email: 'grace@example.com' }] } });

    const result = await handler(workspaceEvent('GET', '/workspaces/ws-1/members', collection));

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({
      members: [{ userId: 'user-2', name: 'Grace', email: 'grace@example.com', role: 'admin', joinedAt: '2026-01-01T00:00:00.000Z' }],
    });
  });

  test('returns 500 with the route message when the query throws', async () => {
    ddbMock.on(QueryCommand).rejects(new Error('boom'));

    const result = await handler(workspaceEvent('GET', '/workspaces/ws-1/members', collection));

    expect(result.statusCode).toBe(500);
    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list members' } });
  });
});

describe('POST /workspaces/{workspaceId}/members', () => {
  const invite = (body: unknown) => handler(workspaceEvent('POST', '/workspaces/ws-1/members', { ...collection, body }));

  test('adds the member and returns 201 built from the write -- no roster re-query', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [{ id: 'user-2', name: 'Grace', email: 'grace@example.com' }] });
    ddbMock.on(PutCommand).resolves({});

    const result = await invite({ email: '  Grace@Example.com ' });

    expect(result.statusCode).toBe(201);
    expect(jsonBody(result)).toEqual({
      member: {
        userId: 'user-2',
        name: 'Grace',
        email: 'grace@example.com',
        role: 'member',
        filamentPermissions: NO_PERMISSIONS,
        joinedAt: expect.any(String),
      },
    });
    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(1); // only the email lookup
    expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input.ExpressionAttributeValues).toEqual({ ':email': 'EMAIL#grace@example.com' });
    expect(ddbMock.commandCalls(PutCommand)[0].args[0].input.Item).toMatchObject({ ...MEMBER_KEY, role: 'member' });
  });

  test('returns 400 when email is missing, without looking anyone up', async () => {
    const result = await invite({});

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result).error).toMatchObject({ code: 'VALIDATION_ERROR', message: 'email is required' });
    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(0);
  });

  test('returns 404 when no Filacrypt user has that email', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [] });

    const result = await invite({ email: 'nobody@example.com' });

    expect(result.statusCode).toBe(404);
    expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'No Filacrypt user with that email' } });
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
  });

  test('returns 409 when the user is already a member', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [{ id: 'user-2', name: 'Grace' }] });
    ddbMock.on(PutCommand).rejects(conditionalCheckFailed());

    const result = await invite({ email: 'grace@example.com' });

    expect(result.statusCode).toBe(409);
    expect(jsonBody(result)).toEqual({
      error: { code: 'ALREADY_MEMBER', message: 'User is already a member of this workspace' },
    });
  });

  test('returns 500 with the route message on an unexpected failure', async () => {
    ddbMock.on(QueryCommand).rejects(new Error('boom'));

    const result = await invite({ email: 'grace@example.com' });

    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to add member' } });
  });
});

describe('PATCH /workspaces/{workspaceId}/members/{userId}/role', () => {
  const setRole = (body: unknown) =>
    handler(workspaceEvent('PATCH', '/workspaces/ws-1/members/user-2/role', { ...target, body }));

  test('updates the role and returns the updated member', async () => {
    ddbMock.on(GetCommand, { Key: MEMBER_KEY }).resolves({ Item: { role: 'member' } });
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolves({ Item: { name: 'Grace', email: 'grace@example.com' } });
    ddbMock.on(UpdateCommand).resolves({ Attributes: { role: 'admin', joinedAt: '2026-01-01T00:00:00.000Z' } });

    const result = await setRole({ role: 'admin' });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({
      member: { userId: 'user-2', name: 'Grace', email: 'grace@example.com', role: 'admin', joinedAt: '2026-01-01T00:00:00.000Z' },
    });
    expect(ddbMock.commandCalls(UpdateCommand)[0].args[0].input).toMatchObject({ Key: MEMBER_KEY, ExpressionAttributeValues: { ':role': 'admin' } });
  });

  test.each(['owner', 'superadmin'])('rejects role %s as an invalid value without writing', async (role) => {
    const result = await setRole({ role });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result).error).toMatchObject({ code: 'VALIDATION_ERROR', message: 'role must be one of: admin, member' });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('returns 404 when the target is not a member', async () => {
    ddbMock.on(GetCommand).resolves({});
    ddbMock.on(UpdateCommand).rejects(conditionalCheckFailed());

    const result = await setRole({ role: 'member' });

    expect(result.statusCode).toBe(404);
    expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'Member not found' } });
  });

  test("rejects changing the workspace owner's role, which would orphan the workspace", async () => {
    ddbMock.on(GetCommand, { Key: MEMBER_KEY }).resolves({ Item: { role: 'owner' } });

    const result = await setRole({ role: 'member' });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result).error.message).toBe(
      "Cannot change the workspace owner's role -- use account deletion's ownership transfer instead",
    );
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});

describe('PATCH /workspaces/{workspaceId}/members/{userId}/permissions', () => {
  const setPermissions = (body: unknown) =>
    handler(workspaceEvent('PATCH', '/workspaces/ws-1/members/user-2/permissions', { ...target, body }));

  beforeEach(() => ddbMock.on(GetCommand, { Key: MEMBER_KEY }).resolves({ Item: { role: 'member', filamentPermissions: NO_PERMISSIONS } }));

  test('updates the specified permissions and returns the updated member', async () => {
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolves({ Item: { name: 'Grace', email: 'grace@example.com' } });
    ddbMock.on(UpdateCommand).resolves({
      Attributes: { role: 'member', filamentPermissions: { ...NO_PERMISSIONS, read: true }, joinedAt: '2026-01-01T00:00:00.000Z' },
    });

    const result = await setPermissions({ filamentPermissions: { read: true } });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result).member).toMatchObject({ userId: 'user-2', filamentPermissions: { ...NO_PERMISSIONS, read: true } });
    expect(ddbMock.commandCalls(UpdateCommand)[0].args[0].input).toMatchObject({
      UpdateExpression: 'SET filamentPermissions.#k0 = :v0',
      ExpressionAttributeNames: { '#k0': 'read' },
      ExpressionAttributeValues: { ':v0': true },
    });
  });

  test.each([
    [{ filamentPermissions: { read: 'yes' } }, 'filamentPermissions.read must be true or false'],
    [{ filamentPermissions: { archive: true } }, "filamentPermissions.archive isn't a known field"],
    [{}, 'filamentPermissions is required'],
  ])('returns 400 without writing for %j', async (body, message) => {
    const result = await setPermissions(body);

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result).error.message).toBe(message);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('returns 404 when the target is not a member', async () => {
    ddbMock.on(GetCommand, { Key: MEMBER_KEY }).resolves({});

    const result = await setPermissions({ filamentPermissions: { read: true } });

    expect(result.statusCode).toBe(404);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  // An owner's membership stores no permissions, so DynamoDB would reject the write.
  test("returns 400, not 500, for the workspace owner's permissions, which can't be changed", async () => {
    ddbMock.on(GetCommand, { Key: MEMBER_KEY }).resolves({ Item: { role: 'owner' } });

    const result = await setPermissions({ filamentPermissions: { read: false } });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'The workspace owner always has full access' } });
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });
});

describe('DELETE /workspaces/{workspaceId}/members/{userId}', () => {
  beforeEach(() => {
    ddbMock.on(QueryCommand).resolves({ Items: [{ PK: 'USER#user-2', SK: 'NOTIFICATION#n-1', workspaceId: 'ws-1' }, { PK: 'USER#user-2', SK: 'NOTIFICATION#n-2', workspaceId: 'ws-2' }] });
    ddbMock.on(BatchWriteCommand).resolves({});
  });

  test('removes the member, and what they were told about this workspace, and returns 204', async () => {
    ddbMock.on(DeleteCommand).resolves({});

    const result = await handler(workspaceEvent('DELETE', '/workspaces/ws-1/members/user-2', target));

    expect(result.statusCode).toBe(204);
    expect(ddbMock.commandCalls(DeleteCommand)[0].args[0].input.Key).toEqual(MEMBER_KEY);
    expect(ddbMock.commandCalls(BatchWriteCommand)[0].args[0].input.RequestItems).toEqual({
      'test-table': [{ DeleteRequest: { Key: { PK: 'USER#user-2', SK: 'NOTIFICATION#n-1' } } }],
    });
  });

  test('returns 403 for someone who has become the owner', async () => {
    ddbMock.on(DeleteCommand).rejects(conditionalCheckFailed());
    ddbMock.on(GetCommand).resolves({ Item: { role: 'owner' } });

    const result = await handler(workspaceEvent('DELETE', '/workspaces/ws-1/members/user-2', target));

    expect(result.statusCode).toBe(403);
    expect(jsonBody(result).error.code).toBe('FORBIDDEN');
  });

  test('returns 404 when the target is not a member', async () => {
    ddbMock.on(DeleteCommand).rejects(conditionalCheckFailed());
    ddbMock.on(GetCommand).resolves({});

    const result = await handler(workspaceEvent('DELETE', '/workspaces/ws-1/members/user-2', target));

    expect(result.statusCode).toBe(404);
    expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'Member not found' } });
  });
});
