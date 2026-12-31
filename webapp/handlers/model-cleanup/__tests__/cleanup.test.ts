/** A run from start to finish, over a bucket that is only a list of keys. */
import { readFileSync } from 'fs';
import path from 'path';
import { handler } from '../index.js';

const event = JSON.parse(readFileSync(path.join(__dirname, '../model-cleanup.event.json'), 'utf8')) as { workspaceId: string };

let keys: string[];

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (init?.method === 'DELETE') {
      keys = keys.filter((key) => `/${key}` !== url.pathname);
      return new Response(null, { status: 204 });
    }
    const found = keys.filter((key) => key.startsWith(url.searchParams.get('prefix')!));
    return new Response(found.map((key) => `<Key>${key}</Key>`).join(''));
  });
});
afterEach(() => jest.restoreAllMocks());

test('deletes the models of that workspace and of no other', async () => {
  const other = 'workspaces/other/projects/p/f';
  keys = [`workspaces/${event.workspaceId}/projects/p/f`, `pending/workspaces/${event.workspaceId}/projects/p/g`, other];
  await handler(event);
  expect(keys).toEqual([other]);
});

test.each([[undefined], [{}], [{ workspaceId: '' }], [{ workspaceId: '../' }]])('deletes nothing for %j', async (wrong) => {
  keys = ['workspaces/a/projects/p/f'];
  await expect(handler(wrong)).rejects.toThrow();
  expect(keys).toHaveLength(1);
});
