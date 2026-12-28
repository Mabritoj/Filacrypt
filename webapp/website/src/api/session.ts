import { fetchAuthSession } from 'aws-amplify/auth';

const listeners = new Set<() => void>();

/** Calls back when a request finds that the person is no longer signed in. Returns how to stop. */
export function onSessionEnded(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The token every request to the backend carries. Amplify renews it while it
 * can; once it can't, the person has to sign in again: whoever listens is told
 * (`useSession`, which leads to the sign-in page), and the request isn't sent.
 */
export async function getIdToken(): Promise<string> {
  const session = await fetchAuthSession();
  const token = session.tokens?.idToken?.toString();
  if (!token) {
    listeners.forEach((listener) => listener());
    throw new Error('Your session has expired. Please sign in again.');
  }
  return token;
}
