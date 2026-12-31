import { vi } from 'vitest';

/** Stands in for the browser's storage for files, which jsdom doesn't have. Returns what's in it. */
export function fakeCaches() {
  const kept = new Map<string, Response>();
  const cache = {
    match: async (key: string) => kept.get(key)?.clone(),
    put: async (key: string, response: Response) => {
      kept.delete(key);
      kept.set(key, response);
    },
    keys: async () => [...kept.keys()],
    delete: async (key: string) => kept.delete(key),
  };
  vi.stubGlobal('caches', {
    open: async () => cache,
    delete: async () => {
      kept.clear();
      return true;
    },
  });
  return kept;
}
