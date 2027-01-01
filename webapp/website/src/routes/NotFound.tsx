import type { ReactNode } from 'react';
import { AppHeader } from '../components/AppHeader';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpool } from '../components/LoadingSpool';
import { PageShell } from '../components/PageShell';
import { RequireProfile } from '../components/RequireProfile';
import { useSession } from '../hooks/useSession';
import styles from './NotFound.module.css';

/**
 * Any address that isn't a page. Someone signed in keeps the app's bar and their
 * theme around it; for anyone else it's dark, like the pages they can see.
 */
export function NotFound() {
  switch (useSession()) {
    case 'checking':
      return (
        <PageShell centered>
          <LoadingSpool message="Loading…" />
        </PageShell>
      );
    case 'signedIn':
      return (
        <RequireProfile>
          <PageShell centered header={<AppHeader />}>
            <Message action={<Button to="/inventory">Back to inventory</Button>} />
          </PageShell>
        </RequireProfile>
      );
    default:
      return (
        <div className={styles.signedOut} data-theme="dark">
          <Message action={<Button to="/">Back to Filacrypt</Button>} />
        </div>
      );
  }
}

function Message({ action }: { action: ReactNode }) {
  return (
    <EmptyState picture="notFound" title="This page wandered off" titleAs="h1" action={action}>
      Check the address, or go back and start from there.
    </EmptyState>
  );
}
