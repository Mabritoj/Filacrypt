/**
 * The authorizer, driven through `handler` against mocked DynamoDB: every
 * route's rule for every kind of caller, and the token / event / error paths.
 */
import { createHash, randomUUID } from 'crypto';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { verifyBearerToken, UnauthorizedError } from 'workspace-auth';

jest.mock('workspace-auth', () => ({
  ...jest.requireActual('workspace-auth'),
  verifyBearerToken: jest.fn(),
}));

import { handler } from '../index.js';
import { ROUTE_REQUIREMENTS } from '../util/routeRequirements.js';
import { logger } from '../util/logger.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const mockVerify = verifyBearerToken as jest.Mock;

const NONE = { create: false, read: false, update: false, delete: false };
const memberKey = (userId: string) => ({ Key: { PK: 'WORKSPACE#ws-1', SK: `MEMBER#${userId}` } });

/** Stores the caller's membership (undefined = not a member) and, optionally, a removal target's. */
function given(caller: Record<string, unknown> | undefined, target?: Record<string, unknown>) {
  ddbMock.on(GetCommand, memberKey('caller')).resolves({ Item: caller && { ...memberKey('caller').Key, ...caller } });
  ddbMock.on(GetCommand, memberKey('target')).resolves({ Item: target && { ...memberKey('target').Key, ...target } });
}

function event(
  routeKey: string,
  pathParameters: Record<string, string> = { workspaceId: 'ws-1', userId: 'target' },
  headers: Record<string, string> = { authorization: 'Bearer good' },
  requestId = 'req-1',
) {
  return { routeKey, pathParameters, headers, requestContext: { requestId } };
}

const ALLOW = (role: string) => ({ isAuthorized: true, context: { userId: 'caller', role } });
const DENY = { isAuthorized: false };

beforeEach(() => {
  jest.restoreAllMocks();
  ddbMock.reset();
  ddbMock.on(GetCommand).resolves({});
  mockVerify.mockReset();
  mockVerify.mockResolvedValue('caller');
});

describe('decision matrix', () => {
  // Callers: owner, admin, a member with every filament flag, a member with none, a non-member.
  const OWNER = { role: 'owner' };
  const ADMIN = { role: 'admin' };
  const FULL_MEMBER = { role: 'member', filamentPermissions: { create: true, read: true, update: true, delete: true } };
  const BARE_MEMBER = { role: 'member', filamentPermissions: NONE };

  // [routeKey, owner, admin, member with all flags, member with none]; a non-member is always denied.
  const MATRIX: [string, boolean, boolean, boolean, boolean][] = [
    ['GET /workspaces/{workspaceId}', true, true, true, true],
    ['PATCH /workspaces/{workspaceId}', true, true, false, false],
    ['GET /workspaces/{workspaceId}/spools', true, true, true, false],
    ['POST /workspaces/{workspaceId}/spools', true, true, true, false],
    ['GET /workspaces/{workspaceId}/spools/{spoolId}', true, true, true, false],
    ['PATCH /workspaces/{workspaceId}/spools/{spoolId}', true, true, true, false],
    ['DELETE /workspaces/{workspaceId}/spools/{spoolId}', true, true, true, false],
    ['GET /workspaces/{workspaceId}/spools/{spoolId}/usage', true, true, true, false],
    ['GET /workspaces/{workspaceId}/members', true, true, true, true],
    ['POST /workspaces/{workspaceId}/members', true, true, false, false],
    ['PATCH /workspaces/{workspaceId}/members/{userId}/role', true, false, false, false],
    ['PATCH /workspaces/{workspaceId}/members/{userId}/permissions', true, true, false, false],
    ['DELETE /workspaces/{workspaceId}/members/{userId}', true, true, false, false],
    ['GET /workspaces/{workspaceId}/printers', true, true, true, false],
    ['POST /workspaces/{workspaceId}/printers', true, true, false, false],
    ['PATCH /workspaces/{workspaceId}/printers/{printerId}', true, true, false, false],
    ['DELETE /workspaces/{workspaceId}/printers/{printerId}', true, true, false, false],
    ['GET /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}', true, true, true, false],
    ['PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}', true, true, true, false],
    ['DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}', true, true, true, false],
    ['POST /workspaces/{workspaceId}/prints', true, true, true, false],
    ['GET /workspaces/{workspaceId}/prints/needs-spool', true, true, true, false],
    ['PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool', true, true, true, false],
    ['GET /workspaces/{workspaceId}/projects', true, true, true, false],
    ['POST /workspaces/{workspaceId}/projects', true, true, true, false],
    ['GET /workspaces/{workspaceId}/projects/{projectId}', true, true, true, false],
    ['PATCH /workspaces/{workspaceId}/projects/{projectId}', true, true, true, false],
    ['DELETE /workspaces/{workspaceId}/projects/{projectId}', true, true, true, false],
    ['POST /workspaces/{workspaceId}/projects/{projectId}/files', true, true, true, false],
    ['PATCH /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}', true, true, true, false],
    ['DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}', true, true, true, false],
    ['GET /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model', true, true, true, false],
    ['POST /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model', true, true, true, false],
    ['PUT /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model', true, true, true, false],
    ['PUT /workspaces/{workspaceId}/projects/{projectId}/filament', true, true, true, false],
    ['GET /workspaces/{workspaceId}/connections', true, true, false, false],
    ['POST /workspaces/{workspaceId}/connections', true, true, false, false],
    ['PATCH /workspaces/{workspaceId}/connections/{connectionId}', true, true, false, false],
    ['DELETE /workspaces/{workspaceId}/connections/{connectionId}', true, true, false, false],
    ['PUT /workspaces/{workspaceId}/connections/{connectionId}/printers', false, false, false, false],
  ];

  test('covers every route in the table', () => {
    expect(MATRIX.map(([routeKey]) => routeKey).sort()).toEqual(Object.keys(ROUTE_REQUIREMENTS).sort());
  });

  describe.each(MATRIX)('%s', (routeKey, owner, admin, full, bare) => {
    test.each([
      ['owner', OWNER, owner],
      ['admin', ADMIN, admin],
      ['member with every flag', FULL_MEMBER, full],
      ['member with no flags', BARE_MEMBER, bare],
    ] as const)('%s', async (_who, caller, allowed) => {
      given(caller, { role: 'member' });

      await expect(handler(event(routeKey))).resolves.toEqual(allowed ? ALLOW(caller.role) : DENY);
    });

    test('non-member is denied', async () => {
      given(undefined, { role: 'member' });

      await expect(handler(event(routeKey))).resolves.toEqual(DENY);
    });
  });
});

describe('filament routes check the specific action', () => {
  test.each([
    ['GET /workspaces/{workspaceId}/spools', 'read'],
    ['POST /workspaces/{workspaceId}/spools', 'create'],
    ['PATCH /workspaces/{workspaceId}/spools/{spoolId}', 'update'],
    ['DELETE /workspaces/{workspaceId}/spools/{spoolId}', 'delete'],
    ['GET /workspaces/{workspaceId}/spools/{spoolId}/usage', 'read'],
    ['GET /workspaces/{workspaceId}/printers', 'read'],
    ['GET /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}', 'read'],
    ['PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}', 'update'],
    ['DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}', 'update'],
    ['POST /workspaces/{workspaceId}/prints', 'update'],
    ['GET /workspaces/{workspaceId}/prints/needs-spool', 'read'],
    ['PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool', 'update'],
  ])('%s needs filament:%s and nothing else', async (routeKey, action) => {
    given({ role: 'member', filamentPermissions: { ...NONE, [action]: true } });
    await expect(handler(event(routeKey))).resolves.toEqual(ALLOW('member'));

    const allOthers = { create: true, read: true, update: true, delete: true, [action]: false };
    given({ role: 'member', filamentPermissions: allOthers });
    await expect(handler(event(routeKey))).resolves.toEqual(DENY);
  });

  test('a member without a filamentPermissions field is denied', async () => {
    given({ role: 'member' });

    await expect(handler(event('GET /workspaces/{workspaceId}/spools'))).resolves.toEqual(DENY);
  });
});

describe('removing a member', () => {
  const REMOVE = 'DELETE /workspaces/{workspaceId}/members/{userId}';

  test('nobody can remove the owner, not even an admin', async () => {
    given({ role: 'admin' }, { role: 'owner' });

    await expect(handler(event(REMOVE))).resolves.toEqual(DENY);
    expect(ddbMock.commandCalls(GetCommand).map((c) => c.args[0].input.Key)).toEqual([memberKey('caller').Key, memberKey('target').Key]);
  });

  test.each([
    ['owner', 'admin', ALLOW('owner')],
    ['owner', 'member', ALLOW('owner')],
    ['admin', 'admin', DENY],
    ['admin', 'member', ALLOW('admin')],
  ] as const)('only the owner can remove an admin: %s removing %s', async (caller, target, expected) => {
    given({ role: caller }, { role: target });

    await expect(handler(event(REMOVE))).resolves.toEqual(expected);
  });

  test('an admin cannot remove themselves', async () => {
    given({ role: 'admin' });

    await expect(handler(event(REMOVE, { workspaceId: 'ws-1', userId: 'caller' }))).resolves.toEqual(DENY);
  });

  test('a target who is not a member is let through (the handler then 404s)', async () => {
    given({ role: 'owner' }, undefined);

    await expect(handler(event(REMOVE))).resolves.toEqual(ALLOW('owner'));
  });

  test('the owner cannot remove themselves', async () => {
    given({ role: 'owner' });

    await expect(handler(event(REMOVE, { workspaceId: 'ws-1', userId: 'caller' }))).resolves.toEqual(DENY);
  });

  test('denied without a userId path parameter, before reading a target', async () => {
    given({ role: 'owner' });

    await expect(handler(event(REMOVE, { workspaceId: 'ws-1' }))).resolves.toEqual(DENY);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(1);
  });

  test('a plain member is denied before the target is read', async () => {
    given({ role: 'member', filamentPermissions: NONE }, { role: 'member' });

    await expect(handler(event(REMOVE))).resolves.toEqual(DENY);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(1);
  });
});

describe('before any membership read', () => {
  test('a token that does not verify is denied', async () => {
    mockVerify.mockRejectedValue(new UnauthorizedError('Invalid token'));

    await expect(handler(event('GET /workspaces/{workspaceId}'))).resolves.toEqual(DENY);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
  });

  test('a missing workspaceId is denied', async () => {
    await expect(handler(event('GET /workspaces/{workspaceId}', {}))).resolves.toEqual(DENY);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
  });

  const REMOVE = 'DELETE /workspaces/{workspaceId}/members/{userId}';

  test.each([
    ['workspaceId', { workspaceId: 'ws-1#x', userId: 'target' }],
    ['workspaceId', { workspaceId: 'x'.repeat(101), userId: 'target' }],
    ['userId', { workspaceId: 'ws-1', userId: 'someone else' }],
    ['userId', { workspaceId: 'ws-1', userId: 'x'.repeat(101) }],
  ])('a malformed %s is denied, and its log line leaves out what was sent', async (parameter, pathParameters) => {
    const lines = captureLogs();

    await expect(handler(event(REMOVE, pathParameters))).resolves.toEqual(DENY);

    const denials = lines().filter(({ message }) => message === 'Request denied');
    expect(denials).toEqual([expect.objectContaining({ reason: 'MALFORMED_ID', parameter, userId: 'caller' })]);
    expect(JSON.stringify(denials)).not.toContain(pathParameters[parameter as 'userId']);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
  });

  test('the IDs in use, which are UUIDs, are not malformed', async () => {
    const [workspaceId, userId] = [randomUUID(), randomUUID()];
    const key = (id: string) => ({ Key: { PK: `WORKSPACE#${workspaceId}`, SK: `MEMBER#${id}` } });
    ddbMock.on(GetCommand, key('caller')).resolves({ Item: { role: 'owner' } });
    ddbMock.on(GetCommand, key(userId)).resolves({ Item: { role: 'member' } });

    await expect(handler(event(REMOVE, { workspaceId, userId }))).resolves.toEqual(ALLOW('owner'));
  });

  test('an unknown routeKey is denied', async () => {
    await expect(handler(event('GET /nonexistent/{id}', { workspaceId: 'ws-1' }))).resolves.toEqual(DENY);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
  });

  test('the Authorization header is read in either case', async () => {
    given({ role: 'owner' });

    await handler(event('GET /workspaces/{workspaceId}', undefined, { Authorization: 'Bearer upper' }));
    await handler(event('GET /workspaces/{workspaceId}', undefined, { authorization: 'Bearer lower' }));

    expect(mockVerify.mock.calls).toEqual([['Bearer upper'], ['Bearer lower']]);
  });

  test('reads the caller membership in the path workspace', async () => {
    given({ role: 'owner' });

    await handler(event('GET /workspaces/{workspaceId}'));

    expect(ddbMock.commandCalls(GetCommand)[0].args[0].input).toMatchObject(memberKey('caller'));
  });
});

describe('unexpected errors', () => {
  test('a DynamoDB failure is logged under the request ID and re-thrown (API Gateway answers 500)', async () => {
    ddbMock.on(GetCommand).rejects(Object.assign(new Error('Rate exceeded'), { name: 'ThrottlingException' }));
    const lines = captureLogs();

    await expect(handler(event('GET /workspaces/{workspaceId}', undefined, undefined, 'req-9'))).rejects.toThrow('Rate exceeded');

    expect(lines().filter((line) => line.level === 'ERROR')).toEqual([
      expect.objectContaining({
        message: 'Authorizer failed',
        correlationId: 'req-9',
        routeKey: 'GET /workspaces/{workspaceId}',
        errorName: 'ThrottlingException',
        errorMessage: 'Rate exceeded',
      }),
    ]);
  });

  test('a token-verifier failure that is not an UnauthorizedError is re-thrown, not denied', async () => {
    mockVerify.mockRejectedValue(new Error('JWKS unreachable'));

    await expect(handler(event('GET /workspaces/{workspaceId}'))).rejects.toThrow('JWKS unreachable');
  });
});

describe('a connection', () => {
  const ID = '3f1c2b7e-6d0a-4c55-9a0e-6f2f2d1c9a11';
  const SECRET = 'ab'.repeat(32);
  const KEY = `Bearer filacrypt_${ID}_${SECRET}`;
  const itemKey = (workspaceId: string) => ({ Key: { PK: `WORKSPACE#${workspaceId}`, SK: `CONNECTION#${ID}` } });
  const PRINTS = 'POST /workspaces/{workspaceId}/prints';
  const REPORT = 'PUT /workspaces/{workspaceId}/connections/{connectionId}/printers';
  const ALLOWED = [
    'GET /workspaces/{workspaceId}/printers',
    'PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}',
    'DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}',
    PRINTS,
    REPORT,
  ];
  const call = (routeKey: string, authorization = KEY, pathParameters: Record<string, string> = { workspaceId: 'ws-1', connectionId: ID }) =>
    handler(event(routeKey, pathParameters, { authorization }));

  beforeEach(() => {
    const secretHash = createHash('sha256').update(SECRET).digest('hex');
    ddbMock.on(GetCommand, itemKey('ws-1')).resolves({ Item: { ...itemKey('ws-1').Key, id: ID, name: 'Workshop', secretHash } });
  });

  test.each(Object.keys(ROUTE_REQUIREMENTS).map((routeKey) => [routeKey, ALLOWED.includes(routeKey)] as const))('%s: %s', async (routeKey, allowed) => {
    await expect(call(routeKey)).resolves.toEqual(allowed ? { isAuthorized: true, context: { connectionId: ID, connectionName: 'Workshop' } } : DENY);
    expect(mockVerify).not.toHaveBeenCalled();
  });

  test.each([
    ['a wrong key', 'INVALID_KEY', () => call(PRINTS, KEY.replace(/b$/, 'c'))],
    ['a key that is cut off', 'INVALID_KEY', () => call(PRINTS, KEY.slice(0, -1))],
    ['another workspace', 'INVALID_KEY', () => call(PRINTS, KEY, { workspaceId: 'ws-2' })],
    ["another connection's printers", 'OTHER_CONNECTION', () => call(REPORT, KEY, { workspaceId: 'ws-1', connectionId: 'other' })],
    ['a route for people', 'PEOPLE_ONLY', () => call('GET /workspaces/{workspaceId}/spools')],
    ['an unknown route', 'UNKNOWN_ROUTE', () => call('GET /nope')],
    ['no workspace', 'MISSING_WORKSPACE', () => call(PRINTS, KEY, {})],
    ['a malformed workspace', 'MALFORMED_ID', () => call(PRINTS, KEY, { workspaceId: 'ws 1' })],
  ])('is denied for %s (%s), without its key in the log', async (_what, reason, request) => {
    const lines = captureLogs();

    await expect(request()).resolves.toEqual(DENY);

    expect(lines().filter(({ message }) => message === 'Request denied')).toEqual([expect.objectContaining({ reason })]);
    expect(JSON.stringify(lines())).not.toContain('abababab');
  });

  test('is denied on the first request after it was disconnected', async () => {
    await expect(call(PRINTS)).resolves.toMatchObject({ isAuthorized: true });
    ddbMock.on(GetCommand, itemKey('ws-1')).resolves({});
    await expect(call(PRINTS)).resolves.toEqual(DENY);
  });
});

/** Captures every structured log line written from now on. */
function captureLogs() {
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  return () => logSpy.mock.calls.map(([line]) => JSON.parse(line as string) as Record<string, unknown>);
}

describe('every decision is logged once, under the request ID', () => {
  const VIEW = 'GET /workspaces/{workspaceId}';
  const SETTINGS = 'PATCH /workspaces/{workspaceId}';
  const ROLE = 'PATCH /workspaces/{workspaceId}/members/{userId}/role';
  const DELETE_SPOOL = 'DELETE /workspaces/{workspaceId}/spools/{spoolId}';
  const REMOVE = 'DELETE /workspaces/{workspaceId}/members/{userId}';
  // The decision lines, without the entry/finish trace lines every layer writes.
  const decisions = (lines: Record<string, unknown>[]) => lines.filter((line) => line.phase === undefined);

  test('an allow is one info line with the role', async () => {
    given({ role: 'admin' });
    const lines = captureLogs();

    await handler(event(SETTINGS));

    expect(decisions(lines())).toEqual([
      expect.objectContaining({
        level: 'INFO',
        message: 'Request authorized',
        service: 'permission-authorizer',
        correlationId: 'req-1',
        routeKey: SETTINGS,
        workspaceId: 'ws-1',
        userId: 'caller',
        role: 'admin',
      }),
    ]);
  });

  test.each([
    ['INVALID_TOKEN', VIEW, undefined, () => mockVerify.mockRejectedValue(new UnauthorizedError('Invalid token')), { detail: 'Invalid token' }],
    ['MISSING_WORKSPACE', VIEW, {}, () => given({ role: 'owner' }), {}],
    ['UNKNOWN_ROUTE', 'GET /nonexistent/{id}', { workspaceId: 'ws-1' }, () => given({ role: 'owner' }), {}],
    ['NOT_A_MEMBER', VIEW, undefined, () => given(undefined), {}],
    ['ROLE_REQUIRED', SETTINGS, undefined, () => given({ role: 'member', filamentPermissions: NONE }), { role: 'member', required: 'owner or admin' }],
    ['ROLE_REQUIRED', ROLE, undefined, () => given({ role: 'admin' }), { role: 'admin', required: 'owner' }],
    [
      'FILAMENT_PERMISSION_MISSING',
      DELETE_SPOOL,
      { workspaceId: 'ws-1', spoolId: 's-1' },
      () => given({ role: 'member', filamentPermissions: NONE }),
      { role: 'member', action: 'delete' },
    ],
    ['MISSING_TARGET_USER', REMOVE, { workspaceId: 'ws-1' }, () => given({ role: 'owner' }), {}],
    ['ROLE_REQUIRED', REMOVE, undefined, () => given({ role: 'admin' }, { role: 'admin' }), { role: 'admin', required: 'owner', targetUserId: 'target' }],
    ['CANNOT_REMOVE_OWNER', REMOVE, undefined, () => given({ role: 'admin' }, { role: 'owner' }), { targetUserId: 'target' }],
  ] as const)('%s: one warning line, with the reason (%s)', async (reason, routeKey, pathParameters, arrange, details) => {
    arrange();
    const lines = captureLogs();

    await expect(handler(event(routeKey, pathParameters as Record<string, string> | undefined))).resolves.toEqual(DENY);

    expect(decisions(lines())).toEqual([
      expect.objectContaining({ level: 'WARN', message: 'Request denied', correlationId: 'req-1', routeKey, reason, ...details }),
    ]);
  });

  test('no log line ever contains the bearer token', async () => {
    const token = 'Bearer eyJhbGciOiJSUzI1NiJ9.secret-payload.signature';
    const lines = captureLogs();

    mockVerify.mockRejectedValueOnce(new UnauthorizedError('Invalid token'));
    await handler(event(VIEW, undefined, { authorization: token }));
    given({ role: 'owner' });
    await handler(event(VIEW, undefined, { authorization: token }));

    expect(decisions(lines())).toHaveLength(2);
    expect(JSON.stringify(lines())).not.toContain('secret-payload');
  });

  test("shares the correlation ID with the handler that serves the same request", async () => {
    // API Gateway gives the authorizer and the integration the same requestId;
    // both derive their correlation ID from it, so their lines line up.
    given({ role: 'owner' });
    const lines = captureLogs();
    const { correlationIdFor } = jest.requireActual('event-utils') as typeof import('event-utils');
    const workspaceEvent = { requestContext: { requestId: 'req-shared', http: { method: 'GET' } } };

    await handler(event(VIEW, undefined, undefined, 'req-shared'));

    expect(decisions(lines())[0].correlationId).toBe(correlationIdFor(workspaceEvent));
  });
});
