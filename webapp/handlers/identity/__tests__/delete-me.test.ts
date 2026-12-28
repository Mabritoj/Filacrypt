import { mockClient } from 'aws-sdk-client-mock';
import { CognitoIdentityProviderClient, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBDocumentClient, DeleteCommand, GetCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { handler } from '../index.js';
import { identityEvent, jsonBody, profileItem, MEMBERSHIPS_BY_USER, MEMBERS_OF_WORKSPACE } from './helpers.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const cognitoMock = mockClient(CognitoIdentityProviderClient);

const deleteMe = (body?: unknown) => handler(identityEvent('DELETE', '/me', { body }));
/** Every key deleted, on its own or in a transaction, in order. */
const deletedKeys = () =>
  ddbMock.calls().flatMap(({ args: [command] }) => {
    if (command instanceof DeleteCommand) return [command.input.Key];
    if (command instanceof TransactWriteCommand) return command.input.TransactItems!.flatMap((item) => (item.Delete ? [item.Delete.Key] : []));
    return [];
  });

/** user-1 owns ws-1 with user-2 as a member, so deleting needs a resolution. */
function ownsSharedWorkspace() {
  ddbMock.on(QueryCommand, MEMBERSHIPS_BY_USER).resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] });
  ddbMock.on(QueryCommand, MEMBERS_OF_WORKSPACE).resolves({
    Items: [
      { SK: 'MEMBER#user-1', role: 'owner' },
      { SK: 'MEMBER#user-2', role: 'member' },
    ],
  });
  ddbMock.on(GetCommand, { Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' } }).resolves({ Item: { name: 'Shop' } });
  ddbMock.on(GetCommand, { Key: { PK: 'USER#user-2', SK: 'PROFILE' } }).resolves({ Item: { name: 'Grace' } });
  ddbMock.on(GetCommand, { Key: { PK: 'USER#user-1', SK: 'PROFILE' } }).resolves({ Item: profileItem() });
}

beforeEach(() => {
  ddbMock.reset();
  cognitoMock.reset();
  ddbMock.on(QueryCommand).resolves({ Items: [] });
  ddbMock.on(DeleteCommand).resolves({});
  cognitoMock.on(AdminDeleteUserCommand).resolves({});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

test('deletes the DynamoDB data, then the Cognito user, returning 204', async () => {
  ddbMock.on(GetCommand).resolves({ Item: profileItem() });

  const result = await deleteMe();

  expect(result.statusCode).toBe(204);
  expect(deletedKeys()).toEqual([
    { PK: 'USER#user-1', SK: 'PROFILE' },
    { PK: 'USERNAME#jmabrito', SK: 'RESERVATION' },
  ]);
  expect(cognitoMock.commandCalls(AdminDeleteUserCommand)[0].args[0].input).toEqual({
    UserPoolId: 'test-user-pool',
    Username: 'user-1',
  });
});

test('returns 404 without calling Cognito when the user does not exist', async () => {
  ddbMock.on(GetCommand).resolves({});

  const result = await deleteMe();

  expect(result.statusCode).toBe(404);
  expect(jsonBody(result)).toEqual({ error: { code: 'NOT_FOUND', message: 'User not found' } });
  expect(cognitoMock.commandCalls(AdminDeleteUserCommand)).toHaveLength(0);
});

test('returns 500 and does not call Cognito when the DynamoDB cleanup throws', async () => {
  ddbMock.on(GetCommand).resolves({ Item: profileItem() });
  ddbMock.on(TransactWriteCommand).rejects(new Error('DynamoDB unavailable'));

  const result = await deleteMe();

  expect(result.statusCode).toBe(500);
  expect(jsonBody(result)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete account' } });
  expect(cognitoMock.commandCalls(AdminDeleteUserCommand)).toHaveLength(0);
});

test('still returns 204 when the data is deleted but Cognito deletion fails', async () => {
  ddbMock.on(GetCommand).resolves({ Item: profileItem() });
  cognitoMock.on(AdminDeleteUserCommand).rejects(new Error('Cognito unavailable'));
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});

  const result = await deleteMe();

  expect(result.statusCode).toBe(204);
  const lines = log.mock.calls.map((call) => JSON.parse(call[0] as string));
  expect(lines).toContainEqual(
    expect.objectContaining({
      level: 'ERROR',
      message: 'Account data deleted but Cognito user deletion failed -- manual cleanup needed',
      userId: 'user-1',
    }),
  );
});

test('400s listing every owned multi-member workspace missing a resolution, deleting nothing', async () => {
  ownsSharedWorkspace();

  const result = await deleteMe({ workspaceResolutions: {} });

  expect(result.statusCode).toBe(400);
  expect(jsonBody(result)).toEqual({
    error: {
      code: 'RESOLUTION_REQUIRED',
      message: 'Choose reassign or delete for every workspace you own with other members',
      workspaceIds: ['ws-1'],
    },
  });
  expect(deletedKeys()).toEqual([]);
  expect(cognitoMock.commandCalls(AdminDeleteUserCommand)).toHaveLength(0);
});

test("400s when newOwnerId is not among that workspace's other members", async () => {
  ownsSharedWorkspace();

  const result = await deleteMe({ workspaceResolutions: { 'ws-1': { action: 'reassign', newOwnerId: 'not-a-member' } } });

  expect(result.statusCode).toBe(400);
  expect(jsonBody(result).error.message).toBe('workspaceResolutions.ws-1.newOwnerId must be another member of that workspace');
  expect(deletedKeys()).toEqual([]);
});

test('proceeds with a valid resolution for every owned multi-member workspace', async () => {
  ownsSharedWorkspace();
  ddbMock.on(TransactWriteCommand).resolves({});

  const result = await deleteMe({ workspaceResolutions: { 'ws-1': { action: 'reassign', newOwnerId: 'user-2' } } });

  expect(result.statusCode).toBe(204);
  expect(ddbMock.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems![1].Update!.Key).toEqual({
    PK: 'WORKSPACE#ws-1',
    SK: 'MEMBER#user-2',
  });
  expect(deletedKeys()).toEqual([
    { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' },
    { PK: 'USER#user-1', SK: 'PROFILE' },
    { PK: 'USERNAME#jmabrito', SK: 'RESERVATION' },
  ]);
});

test('returns 400 for a malformed JSON body, before touching anything', async () => {
  const result = await handler(identityEvent('DELETE', '/me', { rawBody: '{not json' }));

  expect(result.statusCode).toBe(400);
  expect(ddbMock.calls()).toHaveLength(0);
});

test('returns 400, not 500, for a JSON body that is not an object, before touching anything', async () => {
  const result = await handler(identityEvent('DELETE', '/me', { rawBody: 'null' }));

  expect(result.statusCode).toBe(400);
  expect(jsonBody(result)).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Request body must be a JSON object' } });
  expect(ddbMock.calls()).toHaveLength(0);
});
