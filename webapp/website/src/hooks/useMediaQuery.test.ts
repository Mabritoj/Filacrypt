import { expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useIsPhone } from './useMediaQuery';

it('follows the window as it crosses the phone breakpoint, and stops when unused', () => {
  const listeners = new Set<() => void>();
  let width = 1280;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 640px)' && width <= 640,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  const { result, unmount } = renderHook(() => useIsPhone());
  expect(result.current).toBe(false);

  width = 390;
  act(() => listeners.forEach((changed) => changed()));
  expect(result.current).toBe(true);

  unmount();
  expect(listeners.size).toBe(0);
});

it('is the wide layout where media queries are not supported', () => {
  vi.stubGlobal('matchMedia', undefined);
  expect(renderHook(() => useIsPhone()).result.current).toBe(false);
});
