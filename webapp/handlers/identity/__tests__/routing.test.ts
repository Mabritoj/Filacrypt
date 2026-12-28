/**
 * Route parity for the identity web layer. Every orchestrator is replaced
 * with a stub that echoes its own name, so each case asserts exactly which
 * workflow a method + path dispatches to.
 *
 * No OPTIONS / 401 / `/api` cases: API Gateway answers CORS preflight and
 * its Cognito JWT authorizer rejects unauthenticated calls before this
 * function is invoked.
 */
import fs from 'fs';
import path from 'path';
import { httpError } from 'domain-errors';
import type { Response } from '../types.js';
import { routesTo } from '../../__tests__/sources.js';
import { identityEvent } from './helpers.js';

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

const send = (method: string, url: string, opts: Parameters<typeof identityEvent>[2] = {}) =>
  handler(identityEvent(method, url, { body: BODIES[`${method} ${url}`], ...opts }));

/** A body each route that takes one accepts. */
const BODIES: Record<string, unknown> = {
  'PATCH /me': { preferences: { theme: 'dark' } },
  'DELETE /me': { workspaceResolutions: { 'ws-1': { action: 'delete' } } },
  'PATCH /me/notifications': { readIds: ['n-1'] },
  'PATCH /me/notification-settings': { low_stock: false },
  'POST /user/setup': { name: 'Ada', username: 'ada' },
};

/** [method, path, expectedOrchestrator] */
const ROUTES: [string, string, string][] = [
  ['GET', '/me/deletion-impact', 'handleGetDeletionImpact'],
  ['GET', '/me/notifications', 'handleListNotifications'],
  ['PATCH', '/me/notifications', 'handleReadNotifications'],
  ['GET', '/me/notification-settings', 'handleGetNotificationSettings'],
  ['PATCH', '/me/notification-settings', 'handleUpdateNotificationSettings'],
  ['GET', '/me', 'handleGetMe'],
  ['PATCH', '/me', 'handleUpdatePreferences'],
  ['DELETE', '/me', 'handleDeleteMe'],
  ['POST', '/user/setup', 'handleSetupUser'],
];

describe('route dispatch', () => {
  it.each(ROUTES)('%s %s -> %s', async (method, url, expected) => {
    const res = await send(method, url);
    expect(res.body).toBe(expected);
  });

  it('covers every orchestrator', () => {
    expect([...new Set(ROUTES.map((r) => r[2]))].sort()).toEqual([...ORCHESTRATOR_NAMES].sort());
  });

  it('serves exactly the routes template.yaml sends here', () => {
    expect(ROUTES.map(([method, url]) => `${method} ${url}`).sort()).toEqual(routesTo('identity'));
  });

  it("passes API Gateway's request ID as the correlation id, with the caller and the checked body", async () => {
    await handler(identityEvent('PATCH', '/me', { userId: 'user-9', rawBody: '{"preferences":{}}', requestId: 'req-test' }));
    expect(calls).toEqual([{ name: 'handleUpdatePreferences', args: ['req-test', 'user-9', {}] }]);

    calls.length = 0;
    await handler(identityEvent('POST', '/user/setup', { userId: 'user-9', email: 'Ada@Example.com', body: { name: ' Ada ', username: 'ada' } }));
    expect(calls[0].args.slice(1)).toEqual([{ userId: 'user-9', email: 'Ada@Example.com', emailVerified: true }, { name: 'Ada', username: 'ada' }]);

    calls.length = 0;
    await send('DELETE', '/me');
    await handler({ ...identityEvent('GET', '/me/notifications'), queryStringParameters: { workspaceId: 'ws-1' } });
    expect(calls.map(({ args }) => args[2])).toEqual([{ 'ws-1': { action: 'delete' } }, 'ws-1']);
  });
});

describe('input', () => {
  it.each(Object.keys(BODIES))('%s refuses a field it does not know, and does nothing', async (route) => {
    const [method, url] = route.split(' ');
    const res = await send(method, url, { body: { ...(BODIES[route] as object), extra: 1 } });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body as string)).toEqual({
      error: { code: 'VALIDATION_ERROR', message: "extra isn't a known field", fields: [{ field: 'extra', message: "isn't a known field" }] },
    });
    expect(calls).toEqual([]);
  });

  it('checks the query of a route that takes one', async () => {
    const res = await handler({ ...identityEvent('GET', '/me/notifications'), queryStringParameters: { workspaceId: 'a#b', page: '2' } });
    expect(JSON.parse(res.body as string).error.message).toBe("workspaceId isn't in the right format; page isn't a known field");
  });
});

describe('web layer concerns', () => {
  it.each([
    ['PUT', '/me'],
    ['DELETE', '/me/notifications'],
    ['POST', '/me/notification-settings'],
    ['POST', '/me'],
    ['GET', '/user/setup'],
    ['POST', '/user'],
    ['GET', '/user/other'],
    ['GET', '/userfoo'],
  ])('returns 405 for %s %s', async (method, url) => {
    const res = await send(method, url);
    expect(res.statusCode).toBe(405);
    expect(JSON.parse(res.body as string)).toEqual({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    expect(calls).toEqual([]);
  });

  it.each([
    ['GET', '/definitely-not-a-route'],
    ['GET', '/me/'],
    ['GET', '/me/other'],
    ['GET', '/workspaces/ws-1'],
  ])('returns 404 for unmatched %s %s', async (method, url) => {
    const res = await send(method, url);
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body as string)).toEqual({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  });

  it('surfaces the status, code, message and details carried by a domain error', async () => {
    orchestratorBehaviour = () => {
      throw httpError(400, 'RESOLUTION_REQUIRED', 'Choose', { workspaceIds: ['ws-1'] });
    };
    const res = await send('DELETE', '/me');
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body as string)).toEqual({ error: { code: 'RESOLUTION_REQUIRED', message: 'Choose', workspaceIds: ['ws-1'] } });
  });

  it.each([
    ['GET', '/me/deletion-impact', 'Failed to compute deletion impact'],
    ['GET', '/me/notifications', 'Failed to fetch notifications'],
    ['PATCH', '/me/notifications', 'Failed to mark notifications as read'],
    ['GET', '/me/notification-settings', 'Failed to fetch notification settings'],
    ['PATCH', '/me/notification-settings', 'Failed to update notification settings'],
    ['GET', '/me', 'Failed to fetch current user'],
    ['PATCH', '/me', 'Failed to update user preferences'],
    ['DELETE', '/me', 'Failed to delete account'],
    ['POST', '/user/setup', 'Failed to set up user'],
  ])("answers a failure of %s %s in its own words, never the internal error", async (method, url, message) => {
    orchestratorBehaviour = () => {
      throw new Error('ResourceNotFound: table prod-secret key AKIA123');
    };
    const res = await send(method, url);
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toMatch(/prod-secret|AKIA123/);
    expect(JSON.parse(res.body as string)).toEqual({ error: { code: 'INTERNAL_ERROR', message } });
  });

  it("returns API Gateway's request ID as X-Correlation-Id, ignores a caller's x-correlation-id, and generates one without a request ID", async () => {
    const fromApiGateway = await send('GET', '/nope', { requestId: 'req-test', headers: { 'x-correlation-id': 'chosen-by-caller' } });
    expect(fromApiGateway.headers?.['X-Correlation-Id']).toBe('req-test');

    const generated = await send('GET', '/nope', { headers: { 'x-correlation-id': 'chosen-by-caller' } });
    expect(generated.headers?.['X-Correlation-Id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('maps a token without a subject to a 500 rather than crashing', async () => {
    const event = identityEvent('GET', '/me');
    event.requestContext.authorizer.jwt.claims.sub = '';
    const res = await handler(event);
    expect(res.statusCode).toBe(500);
    expect(calls).toEqual([]);
  });
});
