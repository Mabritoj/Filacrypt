/** Models kept on this device, so a project that's opened again doesn't download them again. */
const CACHE = 'filacrypt-models';
/** They can be up to 200 MB each. The oldest ones go first. */
const MOST = 5;

const keyOf = (fileId: string) => `/kept-models/${encodeURIComponent(fileId)}`;

/** What `work` gives, or nothing where the browser can't keep files, or has no room for them. */
async function withCache<T>(work: (cache: Cache) => Promise<T>): Promise<T | undefined> {
  // Browsers only have it on https and localhost.
  if (!('caches' in globalThis)) return undefined;
  try {
    return await work(await caches.open(CACHE));
  } catch {
    return undefined;
  }
}

/** The model of a file. It never changes: another version of it is another file. */
export const keptModel = (fileId: string) =>
  withCache(async (cache) => (await cache.match(keyOf(fileId)))?.blob());

export const keepModel = (fileId: string, content: Blob) =>
  withCache(async (cache) => {
    await cache.put(keyOf(fileId), new Response(content));
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, -MOST).map((key) => cache.delete(key)));
  });

/** For when someone signs out: whoever is next may not see them. */
export async function dropKeptModels(): Promise<void> {
  if ('caches' in globalThis) await caches.delete(CACHE).catch(() => false);
}
