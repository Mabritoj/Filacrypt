import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    host: true,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
    // A worker keeps its page, libraries and our own modules from one test file
    // to the next: setting those up again for every file took four times as long
    // as the tests. So a test must not leave anything behind. What it can change
    // is put back after each one, here and in setup.ts, and no test may replace
    // one of our modules (`vi.mock`): fake the network with MSW instead.
    pool: 'forks',
    isolate: false,
    mockReset: true,
    unstubEnvs: true,
    unstubGlobals: true,
    alias: {
      'aws-amplify/auth': fileURLToPath(new URL('./src/test/amplifyAuth.ts', import.meta.url)),
    },
    // Pin the env vars the app reads so tests don't depend on whatever the
    // developer's local .env happens to contain (or on it existing at all --
    // CI and fresh clones have none). MSW handlers build their URLs from the
    // same import.meta.env values, so any non-empty origin works.
    env: {
      VITE_API_URL: 'https://api.test',
      VITE_CHAT_URL: 'https://chat.test/chat',
      // No live updates, except in the tests that are about them.
      VITE_EVENTS_URL: '',
      VITE_COGNITO_USER_POOL_ID: 'us-east-1_test',
      VITE_COGNITO_CLIENT_ID: 'test-client',
    },
    // Vitest's default excludes don't skip .worktrees -- a worktree ever
    // created nested inside website/ (e.g. via a relative `git worktree add`
    // run from the wrong cwd) contains a full copy of every test file,
    // which Vitest then double-discovers and runs alongside the real ones.
    exclude: [...configDefaults.exclude, '**/.worktrees/**'],
  },
});
