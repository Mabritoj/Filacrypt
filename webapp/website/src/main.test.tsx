import { expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { fetchAuthSession } from 'aws-amplify/auth';

/** What Vite reports when a page's download fails. */
function failedDownload() {
  const event = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(event);
  return event;
}

it('starts the app, and reloads it once when part of it fails to download', async () => {
  vi.mocked(fetchAuthSession).mockResolvedValue({});
  document.body.innerHTML = '<div id="root"></div>';
  await act(() => import('./main'));
  expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();

  // jsdom can't reload a page, and says so.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(failedDownload().defaultPrevented).toBe(true);

  // It reloaded a moment ago, so the ErrorBoundary gets to explain this one.
  expect(failedDownload().defaultPrevented).toBe(false);
});
