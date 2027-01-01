import { useEffect, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useUser } from '../api/user';
import { useThemeStore } from '../stores/themeStore';
import { retryFailed } from '../utils/retryFailed';
import { LoadError } from './LoadError';
import { LoadingSpool } from './LoadingSpool';
import { PageShell } from './PageShell';
import { RequireAuth } from './RequireAuth';

export interface RequireProfileProps {
  children: ReactNode;
}

/** RequireAuth, plus a profile: someone who signed in for the first time goes to set theirs up. */
export function RequireProfile({ children }: RequireProfileProps) {
  return (
    <RequireAuth>
      <ProfileGate>{children}</ProfileGate>
    </RequireAuth>
  );
}

function ProfileGate({ children }: RequireProfileProps) {
  const userQuery = useUser();
  const setTheme = useThemeStore((state) => state.setTheme);
  const savedTheme = userQuery.data?.preferences.theme;

  useEffect(() => {
    if (savedTheme) setTheme(savedTheme);
  }, [savedTheme, setTheme]);

  if (userQuery.isPending) {
    return (
      <PageShell centered>
        <LoadingSpool message="Loading…" />
      </PageShell>
    );
  }

  if (userQuery.isError) {
    return (
      <PageShell centered>
        <LoadError message="Your profile didn't load." onRetry={() => retryFailed([userQuery])} />
      </PageShell>
    );
  }

  if (userQuery.data === null) {
    return <Navigate to="/setup" replace />;
  }

  return children;
}
