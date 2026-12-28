import { useEffect, useState } from 'react';
import { fetchAuthSession } from 'aws-amplify/auth';
import { onSessionEnded } from '../api/session';

export type SessionStatus = 'checking' | 'signedIn' | 'signedOut' | 'error';

/**
 * Whether someone is signed in. It's looked up when the component appears, and
 * changes to signed out when a request finds the session has ended.
 */
export function useSession(): SessionStatus {
  const [status, setStatus] = useState<SessionStatus>('checking');

  useEffect(() => {
    let cancelled = false;
    const stopListening = onSessionEnded(() => setStatus('signedOut'));

    fetchAuthSession()
      .then((session) => {
        if (!cancelled) setStatus(session?.tokens ? 'signedIn' : 'signedOut');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error('fetchAuthSession failed', err);
        setStatus('error');
      });

    return () => {
      cancelled = true;
      stopListening();
    };
  }, []);

  return status;
}
