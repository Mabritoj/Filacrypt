/** Every project route, from request to stored items and the message open pages get, over an in-memory table. */
import { createFakeTable, type FakeTable } from '../../../layers/common/test/fakeTable.js';
import { routesTo } from '../../__tests__/sources.js';
import type { ProjectsEvent } from '../types.js';

let mockTable: FakeTable;
// The handler makes its services once, so they get a table that passes every call on to this test's.
jest.mock('data-layer', () => ({
  ...jest.requireActual('data-layer'),
  getMainTable: () => new Proxy({}, { get: (_target, method: keyof FakeTable) => (...args: never[]) => (mockTable[method] as (...args: never[]) => unknown)(...args) }),
}));

import { handler } from '../index.js';

const PROJECTS = '/workspaces/ws-1/projects';
const BLACK = { colorHex: '#26272f', materialType: 'PLA' };
const FILE = { name: 'lamp.3mf', kind: 'model', bedCount: 1, filaments: [{ index: 1, ...BLACK, parts: ['Base'] }], beds: [] };

let fetch: jest.SpyInstance;
let logs: jest.SpyInstance;

const call = async (method: string, path: string, body?: unknown, requestId = 'req-1') => {
  const [, workspaceId, projectId, fileId] = /^\/workspaces\/([^/]+)\/projects(?:\/([^/]+))?(?:\/files\/([^/]+))?/.exec(path)!;
  const result = await handler({
    rawPath: path,
    headers: {},
    pathParameters: { workspaceId, projectId, fileId },
    requestContext: { requestId, http: { method }, authorizer: { lambda: { userId: 'user-1', role: 'member' } } },
    body: body === undefined ? undefined : JSON.stringify(body),
  } as unknown as ProjectsEvent);
  return { status: result.statusCode, body: result.body ? JSON.parse(result.body) : undefined };
};
/** The messages sent since the last look, by channel. */
const heard = () => {
  const sent = fetch.mock.calls.map(([, init]) => JSON.parse(init.body)).map(({ channel, events }) => [channel, JSON.parse(events[0])]);
  fetch.mockClear();
  return Object.fromEntries(sent);
};
const everyone = (projectId: string) => {
  const message = { type: 'project.changed', projectId, workspaceId: 'ws-1', requestId: 'req-1' };
  return { '/users/user-1': message, '/users/user-2': message };
};

beforeEach(() => {
  logs = jest.spyOn(console, 'log').mockImplementation(() => {});
  fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"successful":[],"failed":[]}'));
  mockTable = createFakeTable(
    ...['user-1', 'user-2'].map((userId) => ({ PK: 'WORKSPACE#ws-1', SK: `MEMBER#${userId}`, type: 'MEMBERSHIP', userId, workspaceId: 'ws-1', role: 'member' })),
    ...['jet', 'galaxy'].map((id) => ({ PK: 'WORKSPACE#ws-1', SK: `SPOOL#${id}`, type: 'SPOOL', id, remainingWeightG: 500 })),
  );
});
afterEach(() => jest.restoreAllMocks());

test('a project from adding it to deleting it, and what other pages hear', async () => {
  const added = await call('POST', PROJECTS, { name: ' Desk lamp ' });
  expect(added).toMatchObject({ status: 201, body: { project: { name: 'Desk lamp', files: [], choices: [], createdBy: 'user-1' } } });
  const { id } = added.body.project;
  const project = `${PROJECTS}/${id}`;
  expect(heard()).toEqual(everyone(id));

  const file = await call('POST', `${project}/files`, FILE);
  expect(file).toMatchObject({ status: 201, body: { file: { ...FILE, copies: 1, printed: 0, addedBy: 'user-1' } } });
  expect(heard()).toEqual(everyone(id));

  expect(await call('PATCH', `${project}/files/${file.body.file.id}`, { copies: 2, beds: [{ name: 'lamp.bgcode', grams: [{ index: 1, grams: 42.5 }] }] })).toMatchObject({
    status: 200, body: { file: { copies: 2, beds: [{ name: 'lamp.bgcode', grams: [{ index: 1, grams: 42.5 }], printed: 0 }] } },
  });
  expect(heard()).toEqual(everyone(id));

  expect(await call('PUT', `${project}/filament`, { ...BLACK, spoolIds: ['jet', 'galaxy'] })).toEqual({ status: 204, body: undefined });
  expect(heard()).toEqual(everyone(id));
  expect(await call('PATCH', project, { name: 'Lamp' })).toEqual({ status: 204, body: undefined });
  expect(heard()).toEqual(everyone(id));

  const [one, list] = await Promise.all([call('GET', project), call('GET', PROJECTS)]);
  expect(one).toMatchObject({ status: 200, body: { project: { name: 'Lamp', choices: [{ ...BLACK, spoolIds: ['jet', 'galaxy'] }], files: [{ copies: 2 }] } } });
  expect(list).toEqual({ status: 200, body: { projects: [one.body.project] } });
  expect(heard()).toEqual({});

  expect((await call('DELETE', `${project}/files/${file.body.file.id}`)).status).toBe(204);
  expect((await call('DELETE', project)).status).toBe(204);
  expect(heard()).toEqual(everyone(id));
  expect((await call('GET', PROJECTS)).body).toEqual({ projects: [] });
  expect((await call('GET', project)).status).toBe(404);
});

test('a spool has to exist when it is chosen, and is left out once it is deleted', async () => {
  const { id } = (await call('POST', PROJECTS, { name: 'Lamp' })).body.project;
  await call('POST', `${PROJECTS}/${id}/files`, FILE);
  heard();
  expect(await call('PUT', `${PROJECTS}/${id}/filament`, { ...BLACK, spoolIds: ['jet', 'gone'] })).toMatchObject({ status: 404, body: { error: { message: 'Spool not found' } } });
  expect(heard()).toEqual({});

  await call('PUT', `${PROJECTS}/${id}/filament`, { ...BLACK, spoolIds: ['jet', 'galaxy'] });
  await mockTable.delete({ Key: { PK: 'WORKSPACE#ws-1', SK: 'SPOOL#jet' } });
  expect((await call('GET', `${PROJECTS}/${id}`)).body.project.choices).toEqual([{ ...BLACK, spoolIds: ['galaxy'] }]);
  await mockTable.delete({ Key: { PK: 'WORKSPACE#ws-1', SK: 'SPOOL#galaxy' } });
  expect((await call('GET', PROJECTS)).body.projects[0].choices).toEqual([]);
});

test('a change is saved even if nobody can be told', async () => {
  fetch.mockRejectedValue(new Error('down'));
  expect((await call('POST', PROJECTS, { name: 'Lamp' })).status).toBe(201);
  jest.spyOn(mockTable, 'query').mockRejectedValue(new Error('throttled'));
  expect((await call('POST', PROJECTS, { name: 'Vase' })).status).toBe(201);
  expect(logs.mock.calls.flat().join()).toContain('nobody was told');
});

const ROUTES = [
  ['GET', PROJECTS], ['POST', PROJECTS], ['GET', `${PROJECTS}/p`], ['PATCH', `${PROJECTS}/p`], ['DELETE', `${PROJECTS}/p`],
  ['POST', `${PROJECTS}/p/files`], ['PATCH', `${PROJECTS}/p/files/f`], ['DELETE', `${PROJECTS}/p/files/f`], ['PUT', `${PROJECTS}/p/filament`],
];

test('serves exactly the routes template.yaml sends here', async () => {
  const pattern = (path: string) => path.replace('ws-1', '{workspaceId}').replace('/p', '/{projectId}').replace('/{projectId}rojects', '/projects').replace(/projects\/p\b/, 'projects/{projectId}').replace(/\/f$/, '/{fileId}');
  expect(ROUTES.map(([method, path]) => `${method} ${pattern(path)}`).sort()).toEqual(routesTo('projects'));
  for (const [method, path] of ROUTES) expect([405, method, path]).not.toEqual([(await call(method, path, {})).status, method, path]);
});

test.each(ROUTES.filter(([method]) => /^P/.test(method)))('%s %s refuses a field it does not know', async (method, path) => {
  const { status, body } = await call(method, path, { extra: 1 });
  expect(status).toBe(400);
  expect(body.error.message).toContain("extra isn't a known field");
});

test('other methods and paths, and an unexpected failure', async () => {
  expect((await call('PUT', PROJECTS)).status).toBe(405);
  expect((await call('GET', `${PROJECTS}/p/files`)).status).toBe(405);
  expect((await call('GET', `${PROJECTS}/p/other`)).status).toBe(404);
  jest.spyOn(mockTable, 'query').mockRejectedValue(new Error('secret detail'));
  expect(await call('GET', PROJECTS)).toEqual({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'Failed to list projects' } } });
});
