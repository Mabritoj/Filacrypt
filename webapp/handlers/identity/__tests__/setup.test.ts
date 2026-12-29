import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { handler } from '../index.js';
import { identityEvent, jsonBody, profileItem, userJson, callTimeline, MEMBERSHIPS_BY_USER } from './helpers.js';

const ddbMock = mockClient(DynamoDBDocumentClient);

const PROFILE_KEY = { PK: 'USER#user-1', SK: 'PROFILE' };
const setup = (body?: unknown, opts = {}) => handler(identityEvent('POST', '/user/setup', { body, ...opts }));

const cancelled = (...codes: string[]) =>
  Object.assign(new Error('Transaction cancelled'), {
    name: 'TransactionCanceledException',
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

beforeEach(() => {
  ddbMock.reset();
  ddbMock.on(GetCommand).resolves({});
  ddbMock.on(QueryCommand).resolves({ Items: [] });
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('a new user', () => {
  test('the email-index check writes nothing for a user who has no profile yet', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(201);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('is provisioned in one transaction when the username is available, returning 201', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(201);
    const items = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems!;
    const workspaceId = items[1].Put!.Item!.id;
    expect(jsonBody(result)).toEqual({
      user: { ...userJson(), createdAt: items[0].Put!.Item!.createdAt },
      workspaceIds: [workspaceId],
    });
    expect(items.map((item) => item.Put!.Item!.type)).toEqual(['USER', 'WORKSPACE', 'MEMBERSHIP', 'USERNAME_RESERVATION']);
    expect(items[0].Put).toMatchObject({
      ConditionExpression: 'attribute_not_exists(PK)',
      Item: { PK: 'USER#user-1', name: 'Jonathan', username: 'jmabrito', email: 'jonathan@example.com', emailVerified: true },
    });
    expect(items[3].Put).toMatchObject({ ConditionExpression: 'attribute_not_exists(PK)', Item: { PK: 'USERNAME#jmabrito' } });
  });

  // Regression: the 201 used to re-read the account, and GSI1 (the user ->
  // workspaces index) is eventually consistent, so a brand-new user could get
  // workspaceIds: [] back -- and the website uses workspaceIds[0] as the
  // current workspace.
  test('returns the new workspace in the 201 even while the GSI1 index has not caught up', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolvesOnce({}).resolves({ Item: profileItem() });
    ddbMock.on(QueryCommand, MEMBERSHIPS_BY_USER).resolves({ Items: [] });

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    const workspaceId = ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems![1].Put!.Item!.id;
    expect(result.statusCode).toBe(201);
    expect(jsonBody(result).workspaceIds).toEqual([workspaceId]);
  });

  test.each([
    [{ username: 'jmabrito' }, 'name is required'],
    [{ name: 'Jonathan' }, 'username is required'],
    [{ name: '   ', username: 'jmabrito' }, "name can't be blank"],
  ])('returns 400 for %j without writing', async (body, message) => {
    const result = await setup(body);

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result).error).toMatchObject({ code: 'VALIDATION_ERROR', message });
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });

  test('returns 400 for a malformed JSON body', async () => {
    const result = await setup(undefined, { rawBody: '{not json' });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON' } });
  });

  test('returns 400, not 500, for a JSON body that is not an object', async () => {
    const result = await setup(undefined, { rawBody: 'null' });

    expect(result.statusCode).toBe(400);
    expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Request body must be a JSON object' } });
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });

  test('returns 409 when the username is already reserved', async () => {
    ddbMock.on(GetCommand, { Key: { PK: 'USERNAME#taken', SK: 'RESERVATION' } }).resolves({ Item: { userId: 'other-user' } });

    const result = await setup({ name: 'Jonathan', username: 'taken' });

    expect(result.statusCode).toBe(409);
    expect(jsonBody(result)).toEqual({ error: { code: 'USERNAME_TAKEN', message: 'Username is already taken' } });
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });

  test('treats different casings of the same username as taken', async () => {
    ddbMock.on(GetCommand, { Key: { PK: 'USERNAME#jonathan', SK: 'RESERVATION' } }).resolves({ Item: { userId: 'other-user' } });

    const result = await setup({ name: 'Jonathan', username: 'Jonathan' });

    expect(result.statusCode).toBe(409);
  });

  test('treats a lost race on the user item as success and returns the winning account', async () => {
    ddbMock.on(TransactWriteCommand).rejects(cancelled('ConditionalCheckFailed', 'None', 'None', 'None'));
    const winner = profileItem('user-1', { name: 'Someone Else', username: 'someone' });
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolvesOnce({}).resolves({ Item: winner });
    ddbMock.on(QueryCommand, MEMBERSHIPS_BY_USER).resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-2' }] });

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ user: { ...userJson(), name: 'Someone Else', username: 'someone' }, workspaceIds: ['ws-2'] });
  });

  test('after a lost race, re-reads the winner with a consistent read, so it is never missed', async () => {
    ddbMock.on(TransactWriteCommand).rejects(cancelled('ConditionalCheckFailed', 'None', 'None', 'None'));
    const winner = profileItem('user-1', { name: 'Someone Else', username: 'someone' });
    // An eventually consistent read can still miss the item the winner just wrote.
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolves({});
    ddbMock.on(GetCommand, { Key: PROFILE_KEY, ConsistentRead: true }).resolves({ Item: winner });
    ddbMock.on(QueryCommand, MEMBERSHIPS_BY_USER).resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-2' }] });

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result).user).toMatchObject({ name: 'Someone Else', username: 'someone' });
  });

  test('never answers 200 with an empty body after a lost race', async () => {
    ddbMock.on(TransactWriteCommand).rejects(cancelled('ConditionalCheckFailed', 'None', 'None', 'None'));
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolves({});

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(500);
    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to set up user' } });
  });

  test('treats a lost race on the username reservation as username taken', async () => {
    ddbMock.on(TransactWriteCommand).rejects(cancelled('None', 'None', 'None', 'ConditionalCheckFailed'));

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(409);
    expect(jsonBody(result).error.code).toBe('USERNAME_TAKEN');
  });

  test('returns 500 with the route message on an unexpected failure', async () => {
    ddbMock.on(TransactWriteCommand).rejects(new Error('ProvisionedThroughputExceeded'));

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(500);
    expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to set up user' } });
  });
});

describe('an already-provisioned user', () => {
  beforeEach(() => {
    ddbMock.on(QueryCommand, MEMBERSHIPS_BY_USER).resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] });
  });

  test('gets the existing account back as a no-op, whatever name was sent', async () => {
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolves({ Item: profileItem() });

    const result = await setup({ name: 'ignored', username: 'ignored' });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ user: userJson(), workspaceIds: ['ws-1'] });
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
    // The profile already carries a matching email index: nothing to backfill.
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('is told about a bad body all the same', async () => {
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolves({ Item: profileItem() });

    const result = await setup(undefined, { rawBody: '{not json' });

    expect(result.statusCode).toBe(400);
  });

  test('makes every read in one parallel round', async () => {
    const timeline = callTimeline();
    ddbMock.on(GetCommand).callsFake(timeline.timed('profile', () => ({ Item: profileItem() }), true));
    ddbMock.on(QueryCommand).callsFake(timeline.timed('workspaces', () => ({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] })));

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ user: userJson(), workspaceIds: ['ws-1'] });
    // Both profile reads (the account, and the email-index check) and the
    // workspace query all start before the first profile read finishes.
    expect(timeline.startedBefore('profile', 'profile')).toBe(2);
    expect(timeline.startedBefore('workspaces', 'profile')).toBe(1);
    expect(ddbMock.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test('backfills a missing GSI2 email index onto a profile that predates it', async () => {
    const { GSI2PK: _pk, GSI2SK: _sk, ...older } = profileItem();
    ddbMock.on(GetCommand, { Key: PROFILE_KEY }).resolves({ Item: older });
    ddbMock.on(UpdateCommand).resolves({});

    const result = await setup({ name: 'Jonathan', username: 'jmabrito' });

    expect(result.statusCode).toBe(200);
    expect(ddbMock.commandCalls(UpdateCommand)[0].args[0].input).toEqual({
      TableName: 'test-table',
      Key: PROFILE_KEY,
      UpdateExpression: 'SET GSI2PK = :gsi2pk, GSI2SK = :gsi2sk',
      ExpressionAttributeValues: { ':gsi2pk': 'EMAIL#jonathan@example.com', ':gsi2sk': 'PROFILE' },
      ConditionExpression: 'attribute_exists(PK)',
    });
  });
});
