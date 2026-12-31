/**
 * One correlation ID per API call, the same everywhere the call goes: across
 * the permission authorizer and the handler that serves the request, and
 * through every orchestrator and domain service the handler uses. Runs the
 * real handlers and services against mocked AWS clients.
 *
 * It spans handlers, but lives here because identity is the handler with both
 * AWS SDK packages it mocks (DynamoDB and Cognito) as test dependencies.
 */
import { mockClient } from 'aws-sdk-client-mock';
import { CognitoIdentityProviderClient, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import {
  DynamoDBDocumentClient,
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { verifyBearerToken } from 'workspace-auth';

jest.mock('workspace-auth', () => ({
  ...jest.requireActual('workspace-auth'),
  verifyBearerToken: jest.fn(),
}));

import { handler as authorizer } from '../../permission-authorizer/index.js';
import { handler as workspace } from '../../workspace/index.js';
import { handler as identity } from '../index.js';
import { workspaceEvent } from '../../workspace/__tests__/helpers.js';
import { identityEvent, profileItem, MEMBERSHIPS_BY_USER, MEMBERS_OF_WORKSPACE } from './helpers.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const cognitoMock = mockClient(CognitoIdentityProviderClient);

/** Every structured log line written since the last reset. */
type Line = { service?: string; message?: string; correlationId?: string; layer?: string; step?: string; phase?: string; outcome?: string };
let logLines: () => Line[];

beforeEach(() => {
  jest.restoreAllMocks();
  ddbMock.reset();
  cognitoMock.reset();
  (verifyBearerToken as jest.Mock).mockResolvedValue('user-1');
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  logLines = () => logSpy.mock.calls.map(([line]) => JSON.parse(line as string));
});

/** Asserts every line was written, and tagged with `id`; returns the services that wrote them. */
function expectAllTagged(id: string) {
  const lines = logLines();
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.filter((line) => line.correlationId !== id)).toEqual([]);
  return [...new Set(lines.map((line) => line.service))].sort();
}

test("the authorizer and the workspace handler log one request under API Gateway's one request ID", async () => {
  ddbMock.on(GetCommand, { Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' } }).resolves({ Item: { role: 'owner' } });
  ddbMock.on(GetCommand, { Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' } }).resolves({ Item: { id: 'ws-1', name: 'Shop' } });

  // API Gateway calls the authorizer, then the integration, with the same requestId.
  const decision = await authorizer({
    routeKey: 'GET /workspaces/{workspaceId}',
    pathParameters: { workspaceId: 'ws-1' },
    headers: { authorization: 'Bearer t' },
    requestContext: { requestId: 'req-shared' },
  });
  const response = await workspace(
    workspaceEvent('GET', '/workspaces/ws-1', { pathParameters: { workspaceId: 'ws-1' }, requestId: 'req-shared' }),
  );

  expect(decision).toMatchObject({ isAuthorized: true });
  expect(response.headers?.['X-Correlation-Id']).toBe('req-shared');
  expect(expectAllTagged('req-shared')).toEqual(['data-layer', 'member-service', 'permission-authorizer', 'workspace-handler', 'workspace-service']);
});

test('deleting a spool: the orchestrator and every service it calls log under the request ID', async () => {
  ddbMock.on(DeleteCommand).resolves({});
  ddbMock.on(QueryCommand).resolves({ Items: [{ PK: 'SPOOL#s-1', SK: 'EVENT#1' }] });
  ddbMock.on(BatchWriteCommand).resolves({});

  const response = await workspace(
    workspaceEvent('DELETE', '/workspaces/ws-1/spools/s-1', { pathParameters: { workspaceId: 'ws-1', spoolId: 's-1' }, requestId: 'req-del' }),
  );

  expect(response.statusCode).toBe(204);
  expect(response.headers?.['X-Correlation-Id']).toBe('req-del');
  expect(expectAllTagged('req-del')).toEqual([
    'data-layer',
    'live-channel',
    'live-update-service',
    'member-service',
    'spool-service',
    'usage-service',
    'workspace-handler',
  ]);
});

test('deleting an account: the facade and every service it coordinates log under the request ID', async () => {
  // user-1 is the only member of ws-1, which has one spool with usage history.
  ddbMock.on(GetCommand, { Key: { PK: 'USER#user-1', SK: 'PROFILE' } }).resolves({ Item: profileItem() });
  ddbMock.on(QueryCommand, MEMBERSHIPS_BY_USER).resolves({ Items: [{ GSI1SK: 'WORKSPACE#ws-1' }] });
  ddbMock.on(QueryCommand, MEMBERS_OF_WORKSPACE).resolves({ Items: [{ SK: 'MEMBER#user-1', role: 'owner' }] });
  ddbMock.on(QueryCommand, { ExpressionAttributeValues: { ':pk': 'USER#user-1' } }).resolves({ Items: [] });
  ddbMock.on(QueryCommand, { KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': 'WORKSPACE#ws-1' } }).resolves({
    Items: [
      { PK: 'WORKSPACE#ws-1', SK: 'METADATA' },
      { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' },
      { PK: 'WORKSPACE#ws-1', SK: 'SPOOL#s-1' },
    ],
  });
  ddbMock.on(QueryCommand, { KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': 'SPOOL#s-1' } }).resolves({
    Items: [{ PK: 'SPOOL#s-1', SK: 'EVENT#1' }],
  });
  ddbMock.on(BatchWriteCommand).resolves({});
  ddbMock.on(DeleteCommand).resolves({});
  cognitoMock.on(AdminDeleteUserCommand).resolves({});

  const response = await identity(identityEvent('DELETE', '/me', { body: {}, requestId: 'req-account' }));

  expect(response.statusCode).toBe(204);
  expect(response.headers?.['X-Correlation-Id']).toBe('req-account');
  expect(expectAllTagged('req-account')).toEqual([
    'account-service',
    'background-work',
    'data-layer',
    'identity-handler',
    'member-service',
    'notification-service',
    'usage-service',
    'user-directory',
    'user-service',
    'workspace-service',
  ]);
});

test('two overlapping requests never share or swap IDs', async () => {
  ddbMock.on(DeleteCommand).resolves({});
  ddbMock.on(QueryCommand).resolves({ Items: [] });

  const [a, b] = await Promise.all([
    workspace(workspaceEvent('DELETE', '/workspaces/ws-1/spools/s-a', { pathParameters: { workspaceId: 'ws-1', spoolId: 's-a' }, requestId: 'req-a' })),
    workspace(workspaceEvent('DELETE', '/workspaces/ws-1/spools/s-b', { pathParameters: { workspaceId: 'ws-1', spoolId: 's-b' }, requestId: 'req-b' })),
  ]);

  expect([a.headers?.['X-Correlation-Id'], b.headers?.['X-Correlation-Id']]).toEqual(['req-a', 'req-b']);
  const spoolLines = logLines().filter((line) => line.message === 'Spool deleted') as { correlationId: string; spoolId: string }[];
  expect(spoolLines.map((line) => [line.spoolId, line.correlationId]).sort()).toEqual([
    ['s-a', 'req-a'],
    ['s-b', 'req-b'],
  ]);
});

test('one call traced end to end: entry and finish lines from every layer, nested in order', async () => {
  ddbMock.on(DeleteCommand).resolves({});
  ddbMock.on(QueryCommand).resolves({ Items: [{ PK: 'SPOOL#s-1', SK: 'EVENT#1' }] });
  ddbMock.on(BatchWriteCommand).resolves({});

  await workspace(
    workspaceEvent('DELETE', '/workspaces/ws-1/spools/s-1', { pathParameters: { workspaceId: 'ws-1', spoolId: 's-1' }, requestId: 'req-trace' }),
  );

  const trace = logLines()
    .filter((line) => line.phase !== undefined)
    .map((line) => `${line.phase === 'start' ? '>' : '<'} ${line.layer} ${line.step}`);
  expect(trace).toEqual([
    '> web request',
    '> orchestrator handleDeleteSpool',
    '> service SpoolService.deleteSpool',
    '> data dynamodb.delete',
    '< data dynamodb.delete',
    '< service SpoolService.deleteSpool',
    '> service UsageService.deleteForSpool',
    '> data dynamodb.query',
    '< data dynamodb.query',
    '> data dynamodb.batchDelete',
    '< data dynamodb.batchDelete',
    '< service UsageService.deleteForSpool',
    // Then the members hear about it.
    '> service MemberService.listMemberRecords',
    '> data dynamodb.query',
    '< data dynamodb.query',
    '< service MemberService.listMemberRecords',
    '> service LiveUpdateService.tell',
    '> data appsync.publish',
    '< data appsync.publish',
    '< service LiveUpdateService.tell',
    '< orchestrator handleDeleteSpool',
    '< web request',
  ]);
  expect(logLines().filter((line) => line.phase === 'end').every((line) => line.outcome === 'ok')).toBe(true);
  expect(logLines().every((line) => line.correlationId === 'req-trace')).toBe(true);
});

test('a failure deep down shows on every layer it passes through, and is logged as an error once', async () => {
  ddbMock.on(GetCommand).rejects(Object.assign(new Error('Rate exceeded'), { name: 'ThrottlingException' }));

  const response = await workspace(
    workspaceEvent('GET', '/workspaces/ws-1/spools/s-1', { pathParameters: { workspaceId: 'ws-1', spoolId: 's-1' }, requestId: 'req-fail' }),
  );

  expect(response.statusCode).toBe(500);
  const ends = logLines().filter((line) => line.phase === 'end').map((line) => [line.layer, line.outcome]);
  expect(ends).toEqual([
    ['data', 'error'],
    ['service', 'error'],
    ['orchestrator', 'error'],
    ['web', 'error'], // the web layer answered a 500
  ]);
  expect(logLines().filter((line) => (line as { level?: string }).level === 'ERROR')).toHaveLength(1);
});
