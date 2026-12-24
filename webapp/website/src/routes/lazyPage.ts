import { lazy, type ComponentType } from 'react';

/**
 * A page in its own download. `preload` fetches it ahead of time, so opening
 * it doesn't have to wait.
 */
export function lazyPage<Name extends string>(
  load: () => Promise<Record<Name, ComponentType>>,
  name: Name,
) {
  return Object.assign(
    lazy(async () => ({ default: (await load())[name] })),
    // Only a head start: if it fails, opening the page tries again and reports it.
    { preload: () => void load().catch(() => {}) },
  );
}
