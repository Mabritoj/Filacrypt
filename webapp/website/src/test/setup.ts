import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { useThemeStore } from '../stores/themeStore';
import { installBlobShim } from './blobShim';
import { installDialogShim } from './dialogShim';
import { server } from './msw/server';

installBlobShim();
installDialogShim();

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));

// Test files share a page and the app's modules (see vite.config.ts), so nothing
// may be left behind: whatever a test can change is put back here.
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  server.resetHandlers();
  useThemeStore.setState(useThemeStore.getInitialState(), true);

  // A few files ask for the `node` environment, which has no page.
  if (typeof document === 'undefined') return;
  cleanup();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-theme');
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterAll(() => server.close());
