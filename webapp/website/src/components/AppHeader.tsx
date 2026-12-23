import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useUser } from '../api/user';
import { useWorkspace } from '../api/workspace';
import { useIsPhone } from '../hooks/useMediaQuery';
import { useWorkspaceId } from '../hooks/useWorkspaceId';
import { cx } from '../utils/cx';
import { canFilament } from '../utils/permissions';
import { BrandMark } from './BrandMark';
import { Button } from './Button';
import { PlusIcon } from './icons';
import { ProfileMenu } from './ProfileMenu';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './AppHeader.module.css';

export interface AppHeaderProps {
  breadcrumb?: ReactNode;
  /** A search box for the page, centered in the bar. */
  search?: ReactNode;
  /** Controls for what's on the page, before the ones every page has. */
  actions?: ReactNode;
  /** Off where adding a spool is already under way, or would interrupt an edit. */
  showAddSpool?: boolean;
}

/** The bar at the top of every signed-in page. It stays in view, except on phones. */
export function AppHeader({ breadcrumb, search, actions, showAddSpool = true }: AppHeaderProps) {
  const { data: user } = useUser();
  const { data: workspace } = useWorkspace(useWorkspaceId() ?? '');
  const isPhone = useIsPhone();

  return (
    <header className={cx(styles.topBar, search ? styles.hasSearch : null)}>
      <div className={breadcrumb ? `${styles.left} ${styles.hasBreadcrumb}` : styles.left}>
        <Link to="/" className={styles.brandLink} aria-label="Filacrypt home">
          <BrandMark />
          <span className={styles.brandName}>Filacrypt</span>
        </Link>
        {breadcrumb}
      </div>
      {search}
      <div className={styles.right}>
        {actions}
        {showAddSpool && canFilament(workspace, 'create') && (
          <Button to="/scan" icon={<PlusIcon />} className={styles.addSpool}>
            {isPhone ? <VisuallyHidden>Add spool</VisuallyHidden> : 'Add spool'}
          </Button>
        )}
        <ProfileMenu name={user?.name} email={user?.email} />
      </div>
    </header>
  );
}
