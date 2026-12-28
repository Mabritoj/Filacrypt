/**
 * Route parity for the workspace web layer. Every orchestrator is replaced
 * with a stub that echoes its own name, so each case asserts exactly which
 * workflow a method + path dispatches to.
 *
 * No OPTIONS / 401 / `/api` cases: API Gateway answers CORS preflight and
 * PermissionAuthorizer rejects unauthenticated calls before this function is
 * invoked, and the routes have no `/api` prefix.
 */
import fs from 'fs';
import path from 'path';
import { httpError } from 'domain-errors';
import type { Response } from '../types.js';
import { routesTo } from '../../__tests__/sources.js';
import { workspaceEvent } from './helpers.js';

const ORCHESTRATOR_NAMES = fs
  .readdirSync(path.join(__dirname, '..', 'orchestrators'))
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map((f) => f.replace(/\.ts$/, ''));

let orchestratorBehaviour: (name: string) => Response = (name) => ({ statusCode: 200, body: name });
const calls: { name: string; args: unknown[] }[] = [];

for (const name of ORCHESTRATOR_NAMES) {
  jest.doMock(`../orchestrators/${name}.js`, () => ({
    [name]: jest.fn(async (...args: unknown[]) => {
      calls.push({ name, args });
      return orchestratorBehaviour(name);
    }),
  }));
}

// eslint-disable-next-line @typescript-eslint/no-require-imports -- must load after the doMock calls above
const { handler } = require('../index') as typeof import('../index.js');

beforeEach(() => {
  orchestratorBehaviour = (name) => ({ statusCode: 200, body: name });
  calls.length = 0;
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

const ws = { workspaceId: 'ws-1' };
const spool = { workspaceId: 'ws-1', spoolId: 'spool-1' };
const printer = { workspaceId: 'ws-1', printerId: 'printer-1' };
const slot = { ...printer, slot: '3' };
const printSlot = { workspaceId: 'ws-1', printId: 'print-1', slot: '3' };
const connection = { workspaceId: 'ws-1', connectionId: 'connection-1' };
const member = { workspaceId: 'ws-1', userId: 'user-2' };

/** [method, path, expectedOrchestrator, pathParameters] */
const ROUTES: [string, string, string, Record<string, string>][] = [
  ['GET', '/workspaces/ws-1', 'handleGetWorkspace', ws],
  ['PATCH', '/workspaces/ws-1', 'handleUpdateWorkspace', ws],
  ['GET', '/workspaces/ws-1/spools', 'handleListSpools', ws],
  ['POST', '/workspaces/ws-1/spools', 'handleCreateSpool', ws],
  ['GET', '/workspaces/ws-1/spools/spool-1/usage', 'handleListSpoolUsage', spool],
  ['GET', '/workspaces/ws-1/spools/spool-1', 'handleGetSpool', spool],
  ['PATCH', '/workspaces/ws-1/spools/spool-1', 'handleUpdateSpool', spool],
  ['DELETE', '/workspaces/ws-1/spools/spool-1', 'handleDeleteSpool', spool],
  ['GET', '/workspaces/ws-1/members', 'handleListMembers', ws],
  ['POST', '/workspaces/ws-1/members', 'handleInviteMember', ws],
  ['PATCH', '/workspaces/ws-1/members/user-2/role', 'handleUpdateMemberRole', member],
  ['PATCH', '/workspaces/ws-1/members/user-2/permissions', 'handleUpdateMemberPermissions', member],
  ['DELETE', '/workspaces/ws-1/members/user-2', 'handleRemoveMember', member],
  ['GET', '/workspaces/ws-1/printers', 'handleListPrinters', ws],
  ['POST', '/workspaces/ws-1/printers', 'handleCreatePrinter', ws],
  ['PATCH', '/workspaces/ws-1/printers/printer-1', 'handleUpdatePrinter', printer],
  ['DELETE', '/workspaces/ws-1/printers/printer-1', 'handleDeletePrinter', printer],
  ['GET', '/workspaces/ws-1/printers/printer-1/slots/3', 'handleGetSlot', slot],
  ['PUT', '/workspaces/ws-1/printers/printer-1/slots/3', 'handleLoadSlot', slot],
  ['DELETE', '/workspaces/ws-1/printers/printer-1/slots/3', 'handleUnloadSlot', slot],
  ['POST', '/workspaces/ws-1/prints', 'handleRecordPrint', ws],
  ['GET', '/workspaces/ws-1/prints/needs-spool', 'handleListWaitingPrints', ws],
  ['PUT', '/workspaces/ws-1/prints/print-1/slots/3/spool', 'handleAssignSpool', printSlot],
  ['GET', '/workspaces/ws-1/connections', 'handleListConnections', ws],
  ['POST', '/workspaces/ws-1/connections', 'handleCreateConnection', ws],
  ['PATCH', '/workspaces/ws-1/connections/connection-1', 'handleUpdateConnection', connection],
  ['DELETE', '/workspaces/ws-1/connections/connection-1', 'handleDeleteConnection', connection],
  ['PUT', '/workspaces/ws-1/connections/connection-1/printers', 'handleReportPrinters', connection],
];

const send = (method: string, url: string, pathParameters?: Record<string, string>, headers?: Record<string, string>) =>
  handler(workspaceEvent(method, url, { pathParameters, body: {}, headers }));

describe('route dispatch', () => {
  it.each(ROUTES)('%s %s -> %s', async (method, url, expected, pathParameters) => {
    const res = await send(method, url, pathParameters);
    expect(res.body).toBe(expected);
  });

  it('covers every orchestrator', () => {
    expect([...new Set(ROUTES.map((r) => r[2]))].sort()).toEqual([...ORCHESTRATOR_NAMES].sort());
  });

  it('serves exactly the routes template.yaml sends here', () => {
    const pattern = (url: string) =>
      url
        .replace('ws-1', '{workspaceId}')
        .replace('spool-1', '{spoolId}')
        .replace('user-2', '{userId}')
        .replace('printer-1', '{printerId}')
        .replace('print-1', '{printId}')
        .replace('connection-1', '{connectionId}')
        .replace('slots/3', 'slots/{slot}');
    expect(ROUTES.map(([method, url]) => `${method} ${pattern(url)}`).sort()).toEqual(routesTo('workspace'));
  });

  it("passes API Gateway's request ID as the correlation id, with the caller, path ids and raw body", async () => {
    await handler(
      workspaceEvent('PATCH', '/workspaces/ws-1/members/user-2/role', {
        pathParameters: member,
        rawBody: '{"role":"admin"}',
        requestId: 'req-test',
      }),
    );
    expect(calls).toEqual([{ name: 'handleUpdateMemberRole', args: ['req-test', 'ws-1', 'user-2', '{"role":"admin"}'] }]);

    calls.length = 0;
    await handler(workspaceEvent('POST', '/workspaces/ws-1/spools', { pathParameters: ws, body: {}, requestId: 'req-test' }));
    expect(calls[0].args.slice(0, 3)).toEqual(['req-test', { userId: 'user-1', role: 'owner' }, 'ws-1']);
  });
});

describe('web layer concerns', () => {
  it.each([
    ['PUT', '/workspaces/ws-1', ws],
    ['DELETE', '/workspaces/ws-1', ws],
    ['PUT', '/workspaces/ws-1/spools', ws],
    ['POST', '/workspaces/ws-1/spools/spool-1', spool],
    ['PATCH', '/workspaces/ws-1/spools/spool-1/usage', spool],
    ['DELETE', '/workspaces/ws-1/members', ws],
    ['POST', '/workspaces/ws-1/members/user-2/role', member],
    ['GET', '/workspaces/ws-1/members/user-2/permissions', member],
    ['GET', '/workspaces/ws-1/members/user-2', member],
    ['PUT', '/workspaces/ws-1/printers', ws],
    ['GET', '/workspaces/ws-1/printers/printer-1', printer],
    ['POST', '/workspaces/ws-1/printers/printer-1/slots/3', slot],
    ['GET', '/workspaces/ws-1/prints', ws],
    ['POST', '/workspaces/ws-1/prints/needs-spool', ws],
    ['DELETE', '/workspaces/ws-1/prints/print-1/slots/3/spool', printSlot],
    ['PUT', '/workspaces/ws-1/connections', ws],
    ['GET', '/workspaces/ws-1/connections/connection-1', connection],
    ['GET', '/workspaces/ws-1/connections/connection-1/printers', connection],
  ])('returns 405 for unsupported %s %s', async (method, url, pathParameters) => {
    const res = await send(method, url, pathParameters);
    expect(res.statusCode).toBe(405);
    expect(JSON.parse(res.body as string)).toEqual({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    expect(calls).toEqual([]);
  });

  it.each([
    ['GET', '/definitely-not-a-route'],
    ['GET', '/workspaces'],
    ['GET', '/workspaces/ws-1/spools/spool-1/usage/extra'],
    ['GET', '/workspaces/ws-1/printers/printer-1/slots'],
    ['GET', '/workspaces/ws-1/prints/print-1'],
    ['GET', '/nope/workspaces/ws-1'],
  ])('returns 404 for unmatched %s %s', async (method, url) => {
    const res = await send(method, url);
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body as string)).toEqual({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  });

  it('surfaces the status, code and message carried by a domain error', async () => {
    orchestratorBehaviour = () => {
      throw httpError(409, 'ALREADY_MEMBER', 'Conflict from domain');
    };
    const res = await send('POST', '/workspaces/ws-1/members', ws);
    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body as string)).toEqual({ error: { code: 'ALREADY_MEMBER', message: 'Conflict from domain' } });
  });

  it("does not leak unexpected errors' messages, using the route's own failure message", async () => {
    orchestratorBehaviour = () => {
      throw new Error('ResourceNotFound: table prod-secret key AKIA123');
    };
    const res = await send('POST', '/workspaces/ws-1/spools', ws);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toMatch(/prod-secret|AKIA123/);
    expect(JSON.parse(res.body as string)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to create spool' } });
  });

  it.each([
    ['GET', '/workspaces/ws-1', ws, 'Failed to load workspace'],
    ['PATCH', '/workspaces/ws-1', ws, 'Failed to update workspace'],
    ['GET', '/workspaces/ws-1/spools', ws, 'Failed to list spools'],
    ['POST', '/workspaces/ws-1/spools', ws, 'Failed to create spool'],
    ['GET', '/workspaces/ws-1/spools/spool-1/usage', spool, 'Failed to list usage events'],
    ['GET', '/workspaces/ws-1/spools/spool-1', spool, 'Failed to get spool'],
    ['PATCH', '/workspaces/ws-1/spools/spool-1', spool, 'Failed to update spool'],
    ['DELETE', '/workspaces/ws-1/spools/spool-1', spool, 'Failed to delete spool'],
    ['GET', '/workspaces/ws-1/members', ws, 'Failed to list members'],
    ['POST', '/workspaces/ws-1/members', ws, 'Failed to add member'],
    ['PATCH', '/workspaces/ws-1/members/user-2/role', member, 'Failed to update role'],
    ['PATCH', '/workspaces/ws-1/members/user-2/permissions', member, 'Failed to update permissions'],
    ['DELETE', '/workspaces/ws-1/members/user-2', member, 'Failed to remove member'],
    ['GET', '/workspaces/ws-1/printers', ws, 'Failed to list printers'],
    ['POST', '/workspaces/ws-1/printers', ws, 'Failed to add printer'],
    ['PATCH', '/workspaces/ws-1/printers/printer-1', printer, 'Failed to update printer'],
    ['DELETE', '/workspaces/ws-1/printers/printer-1', printer, 'Failed to remove printer'],
    ['GET', '/workspaces/ws-1/printers/printer-1/slots/3', slot, 'Failed to load slot'],
    ['PUT', '/workspaces/ws-1/printers/printer-1/slots/3', slot, 'Failed to load spool'],
    ['DELETE', '/workspaces/ws-1/printers/printer-1/slots/3', slot, 'Failed to unload spool'],
    ['POST', '/workspaces/ws-1/prints', ws, 'Failed to record print'],
    ['GET', '/workspaces/ws-1/prints/needs-spool', ws, 'Failed to list prints that need a spool'],
    ['PUT', '/workspaces/ws-1/prints/print-1/slots/3/spool', printSlot, 'Failed to move print to a spool'],
    ['GET', '/workspaces/ws-1/connections', ws, 'Failed to list connections'],
    ['POST', '/workspaces/ws-1/connections', ws, 'Failed to add connection'],
    ['PATCH', '/workspaces/ws-1/connections/connection-1', connection, 'Failed to update connection'],
    ['DELETE', '/workspaces/ws-1/connections/connection-1', connection, 'Failed to disconnect'],
    ['PUT', '/workspaces/ws-1/connections/connection-1/printers', connection, 'Failed to report printers'],
  ])('answers a failure of %s %s in its own words', async (method, url, pathParameters, message) => {
    orchestratorBehaviour = () => {
      throw new Error('boom');
    };
    const res = await send(method, url, pathParameters);
    expect(JSON.parse(res.body as string).error.message).toBe(message);
  });

  it("returns API Gateway's request ID as X-Correlation-Id on errors, ignoring a caller's x-correlation-id", async () => {
    orchestratorBehaviour = () => {
      throw httpError(400, 'VALIDATION_ERROR', 'Bad input');
    };
    const res = await handler(
      workspaceEvent('GET', '/workspaces/ws-1', { pathParameters: ws, requestId: 'req-test', headers: { 'x-correlation-id': 'chosen-by-caller' } }),
    );
    expect(res.headers?.['X-Correlation-Id']).toBe('req-test');
  });

  it('generates a correlation id when none is sent, also on 404s', async () => {
    const res = await send('GET', '/definitely-not-a-route');
    expect(res.headers?.['X-Correlation-Id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('never lets a connection act as a person, whatever the authorizer said', async () => {
    const res = await handler(workspaceEvent('POST', '/workspaces/ws-1/connections', { pathParameters: ws, body: {}, connection: 'connection-1' }));
    expect(res.statusCode).toBe(500);
    expect(calls).toEqual([]);
  });

  it('maps a missing path parameter to a 500 rather than crashing', async () => {
    const res = await send('GET', '/workspaces/ws-1/spools', {});
    expect(res.statusCode).toBe(500);
    expect(calls).toEqual([]);
  });
});
