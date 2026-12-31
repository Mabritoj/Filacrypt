import { afterEach, expect, it, vi } from 'vitest';
import { fakeCaches } from '../test/caches';
import { dropKeptModels, keepModel, keptModel } from './keptModels';

afterEach(() => void vi.unstubAllGlobals());

it('keeps the last five models', async () => {
  fakeCaches();
  for (const id of ['1', '2', '3', '4', '5', '6']) await keepModel(id, new Blob([id]));
  expect(await keptModel('1')).toBeUndefined();
  expect((await keptModel('2'))?.size).toBe(1);
  expect((await keptModel('6'))?.size).toBe(1);
  await dropKeptModels();
  expect(await keptModel('6')).toBeUndefined();
});

it('does without in a browser that has no place or no room for them', async () => {
  await keepModel('1', new Blob(['1']));
  expect(await keptModel('1')).toBeUndefined();
  await dropKeptModels();

  vi.stubGlobal('caches', { open: () => Promise.reject(new Error('Quota exceeded')) });
  await keepModel('1', new Blob(['1']));
  expect(await keptModel('1')).toBeUndefined();
});
