import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { LoadError } from './LoadError';
import { LoadingSpool } from './LoadingSpool';
import { PageShell } from './PageShell';

export interface RequireAuthProps {
  children: ReactNode;
}

/** Shows its children to someone who is signed in, and sends everyone else to sign in. */
export function RequireAuth({ children }: RequireAuthProps) {
  const location = useLocation();
  const session = useSession();

  switch (session) {
    case 'checking':
      return (
        <PageShell centered>
          <LoadingSpool message="Loading…" />
        </PageShell>
      );
    case 'error':
      return (
        <PageShell centered>
          <LoadError
            message="Signing you in didn't work."
            onRetry={() => window.location.reload()}
          />
        </PageShell>
      );
    case 'signedOut':
      return <Navigate to="/login" state={{ from: location }} replace />;
    case 'signedIn':
      return children;
  }
}
