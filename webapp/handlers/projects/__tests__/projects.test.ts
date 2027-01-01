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

describe('the model of a file', () => {
  let bucket: Map<string, number>;
  let file: string;
  let id: string;

  /** Live updates as before, and a bucket that only knows how large each file is. */
  beforeEach(async () => {
    bucket = new Map();
    fetch.mockImplementation(async (input, init) => {
      const { hostname, pathname } = new URL(String(input));
      if (!hostname.startsWith('test-models.s3.')) return new Response('{"successful":[],"failed":[]}');
      const key = pathname.slice(1);
      if (init.method === 'HEAD') return new Response(null, bucket.has(key) ? { headers: { 'content-length': String(bucket.get(key)), etag: '"1"' } } : { status: 403 });
      if (init.method === 'DELETE') bucket.delete(key);
      else bucket.set(key, bucket.get(init.headers['x-amz-copy-source'].replace('/test-models/', ''))!);
      return init.method === 'DELETE' ? new Response(null, { status: 204 }) : new Response('<CopyObjectResult/>');
    });
    id = (await call('POST', PROJECTS, { name: 'Lamp' })).body.project.id;
    file = `${PROJECTS}/${id}/files/${(await call('POST', `${PROJECTS}/${id}/files`, FILE)).body.file.id}`;
  });
  const upload = async (bytes: number) => {
    const { body } = await call('POST', `${file}/model`, { bytes });
    bucket.set(body.upload.fields.key, bytes);
    return call('PUT', `${file}/model`);
  };

  test('is uploaded, downloaded with a link, and deleted with its file', async () => {
    expect(await call('GET', `${file}/model`)).toMatchObject({ status: 404 });
    expect(await call('PUT', `${file}/model`)).toMatchObject({ status: 409, body: { error: { code: 'MODEL_NOT_UPLOADED' } } });

    fetch.mockClear();
    expect(await upload(58)).toMatchObject({ status: 200, body: { file: { modelBytes: 58 } } });
    // Other pages can show it from now on.
    expect(fetch.mock.calls.filter(([url]) => String(url).includes('events.test'))).toHaveLength(2);
    expect([...bucket.keys()]).toEqual([expect.stringMatching(new RegExp(`^workspaces/ws-1/projects/${id}/[^/]+$`))]);
    // Asked again after an answer that got lost.
    expect(await call('PUT', `${file}/model`)).toMatchObject({ status: 200, body: { file: { modelBytes: 58 } } });
    expect(await call('POST', `${file}/model`, { bytes: 58 })).toMatchObject({ status: 409, body: { error: { code: 'MODEL_STORED' } } });
    expect((await call('GET', `${file}/model`)).body.url).toContain([...bucket.keys()][0]);

    expect((await call('DELETE', file)).status).toBe(204);
    expect(bucket.size).toBe(0);
  });

  test('goes when a newer version of the file takes its place, or the project goes', async () => {
    await upload(58);
    await call('POST', `${PROJECTS}/${id}/files`, { ...FILE, replaces: [file.split('/').pop()] });
    expect(bucket.size).toBe(0);

    file = `${PROJECTS}/${id}/files/${(await call('POST', `${PROJECTS}/${id}/files`, FILE)).body.file.id}`;
    await upload(58);
    expect((await call('DELETE', `${PROJECTS}/${id}`)).status).toBe(204);
    expect(bucket.size).toBe(0);
  });

  test('is not kept when its file was removed during the upload', async () => {
    const { body } = await call('POST', `${file}/model`, { bytes: 58 });
    bucket.set(body.upload.fields.key, 58);
    mockTable.beforeNextTransaction(() => call('DELETE', file).then(() => {}));
    expect((await call('PUT', `${file}/model`)).status).toBe(404);
    expect(bucket.size).toBe(0);
  });

  test('stays when it was saved but the answer got lost', async () => {
    const { body } = await call('POST', `${file}/model`, { bytes: 58 });
    bucket.set(body.upload.fields.key, 58);
    const save = mockTable.transactWrite.bind(mockTable);
    jest.spyOn(mockTable, 'transactWrite').mockImplementationOnce(async (operations) => {
      await save(operations);
      throw new Error('socket hang up');
    });
    expect(await call('PUT', `${file}/model`)).toMatchObject({ status: 200, body: { file: { modelBytes: 58 } } });
    expect(bucket.size).toBe(1);
  });

  test('can be too large, for one file or for the workspace', async () => {
    expect(await call('POST', `${file}/model`, { bytes: 200 * 1024 ** 2 + 1 })).toMatchObject({ status: 400, body: { error: { fields: [{ field: 'bytes' }] } } });
    mockTable.seed({ PK: 'WORKSPACE#ws-1', SK: 'MODELSTORAGE', type: 'MODELSTORAGE', bytes: 5 * 1024 ** 3 });
    expect(await call('POST', `${file}/model`, { bytes: 1 })).toMatchObject({ status: 409, body: { error: { code: 'STORAGE_FULL' } } });
  });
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
  ['GET', `${PROJECTS}/p/files/f/model`], ['POST', `${PROJECTS}/p/files/f/model`], ['PUT', `${PROJECTS}/p/files/f/model`],
];

test('serves exactly the routes template.yaml sends here', async () => {
  const pattern = (path: string) => path.replace('ws-1', '{workspaceId}').replace('/p', '/{projectId}').replace('/{projectId}rojects', '/projects').replace(/projects\/p\b/, 'projects/{projectId}').replace(/\/f(?=$|\/model)/, '/{fileId}');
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
