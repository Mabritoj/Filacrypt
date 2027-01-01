import { expect, test, vi } from 'vitest';
import { retryFailed } from './retryFailed';

test('gets again only what failed', () => {
  const failed = { isError: true, refetch: vi.fn() };
  const loaded = { isError: false, refetch: vi.fn() };
  retryFailed([failed, loaded]);
  expect(failed.refetch).toHaveBeenCalledTimes(1);
  expect(loaded.refetch).not.toHaveBeenCalled();
});
