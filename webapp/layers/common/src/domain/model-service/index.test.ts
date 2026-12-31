import { LIMITS } from 'input-validation';
import { ModelService } from './index.js';

const FILE = { id: 'file-1', projectId: 'project-1' };
const STORED = { ...FILE, modelBytes: 58 };
const KEY = 'workspaces/ws-1/projects/project-1/file-1';

const store = {
  uploadForm: jest.fn(async () => ({ url: 'https://bucket.test', fields: {} })),
  downloadLink: jest.fn(async () => 'https://bucket.test/link'),
  move: jest.fn(async (): Promise<number | null> => 58),
  remove: jest.fn(async () => {}),
  removeFolder: jest.fn(async () => 2),
};
const service = new ModelService({ store });

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test('an upload goes to where S3 clears up by itself, and then to the folder of its workspace', async () => {
  await service.startUpload('ws-1', FILE, { bytes: 58 }, 0);
  expect(store.uploadForm).toHaveBeenCalledWith(`pending/${KEY}`, 58);
  expect(await service.finishUpload('ws-1', FILE)).toBe(58);
  expect(store.move).toHaveBeenCalledWith(`pending/${KEY}`, KEY);
});

test('one that isn’t there yet can’t be finished', async () => {
  store.move.mockResolvedValueOnce(null);
  await expect(service.finishUpload('ws-1', FILE)).rejects.toMatchObject({ statusCode: 409, code: 'MODEL_NOT_UPLOADED' });
});

test('an upload is refused when there is no room, or when there is a model already', async () => {
  const last = LIMITS.workspaceModelBytes - 58;
  await expect(service.startUpload('ws-1', FILE, { bytes: 58 }, last)).resolves.toBeDefined();
  await expect(service.startUpload('ws-1', FILE, { bytes: 59 }, last)).rejects.toMatchObject({ statusCode: 409, code: 'STORAGE_FULL' });
  await expect(service.startUpload('ws-1', STORED, { bytes: 58 }, 0)).rejects.toMatchObject({ statusCode: 409, code: 'MODEL_STORED' });
});

test('there is only a link for a file that has a model', async () => {
  expect(await service.linkTo('ws-1', STORED)).toBe('https://bucket.test/link');
  expect(store.downloadLink).toHaveBeenCalledWith(KEY);
  await expect(service.linkTo('ws-1', FILE)).rejects.toMatchObject({ statusCode: 404 });
});

test('the models of removed files are deleted, and a failure doesn’t undo the removal', async () => {
  await service.remove('ws-1', [FILE]);
  expect(store.remove).not.toHaveBeenCalled();
  store.remove.mockRejectedValueOnce(new Error('S3 answered 503'));
  await expect(service.remove('ws-1', [FILE, STORED])).resolves.toBeUndefined();
  expect(store.remove).toHaveBeenCalledWith([KEY]);
});

test('a deleted workspace leaves nothing, finished or not', async () => {
  await service.removeWorkspace('ws-1');
  // The slash matters: without it, "ws-1" would take "ws-10" with it.
  expect(store.removeFolder.mock.calls).toEqual([['workspaces/ws-1/'], ['pending/workspaces/ws-1/']]);
});
