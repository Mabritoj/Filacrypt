import { useSyncExternalStore } from 'react';

/**
 * Whether a media query matches, kept up to date. For layout, prefer CSS; use
 * this when a control has to move to a different place in the page.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    () => window.matchMedia?.(query).matches ?? false,
  );
}

/** The app's phone breakpoint (see Responsive Design in CLAUDE.md). */
export function useIsPhone(): boolean {
  return useMediaQuery('(max-width: 640px)');
}
