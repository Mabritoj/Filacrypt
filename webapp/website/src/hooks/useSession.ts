import { useEffect, useState } from 'react';
import { fetchAuthSession } from 'aws-amplify/auth';

export type SessionStatus = 'checking' | 'signedIn' | 'signedOut' | 'error';

/** Whether someone is signed in. It's looked up once, when the component appears. */
export function useSession(): SessionStatus {
  const [status, setStatus] = useState<SessionStatus>('checking');

  useEffect(() => {
    let cancelled = false;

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
    };
  }, []);

  return status;
}
