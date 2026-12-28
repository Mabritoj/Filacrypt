import { vi } from 'vitest';

/**
 * Stands in for `aws-amplify/auth` in every test (see `alias` in
 * vite.config.ts). Someone is signed in unless a test says otherwise, with e.g.
 * `vi.mocked(fetchAuthSession).mockResolvedValue({})`. Each test starts over.
 */
export const fetchAuthSession = vi.fn(async () => ({
  tokens: {
    idToken: { toString: () => 'test-id-token' },
    accessToken: { toString: () => 'test-access-token' },
  },
  userSub: 'user-1',
}));
export const signIn = vi.fn(async () => ({
  isSignedIn: false,
  nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_EMAIL_CODE' },
}));
export const confirmSignIn = vi.fn(async () => ({
  isSignedIn: true,
  nextStep: { signInStep: 'DONE' },
}));
export const signOut = vi.fn(async () => {});
