import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useUser } from '../api/user';
import { useWorkspace } from '../api/workspace';
import { useIsPhone } from '../hooks/useMediaQuery';
import { useWorkspaceId } from '../hooks/useWorkspaceId';
import { cx } from '../utils/cx';
import { canFilament } from '../utils/permissions';
import { BrandMark } from './BrandMark';
import { Breadcrumb, type BreadcrumbItem } from './Breadcrumb';
import { Button } from './Button';
import { PlusIcon } from './icons';
import { NotificationBell } from './NotificationBell';
import { ProfileMenu } from './ProfileMenu';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './AppHeader.module.css';

const PAGES = [
  { to: '/inventory', label: 'Inventory' },
  { to: '/printers', label: 'Printers' },
  { to: '/projects', label: 'Projects' },
];

export interface AppHeaderProps {
  /** For a page below one of the main ones: where it is, from that one down. */
  breadcrumb?: BreadcrumbItem[];
  /** A search box for the page, centered in the bar. */
  search?: ReactNode;
  /** Controls for what's on the page, before the ones every page has. */
  actions?: ReactNode;
  /** Off where adding a spool is already under way, or would interrupt an edit. */
  showAddSpool?: boolean;
}

/**
 * The bar at the top of every signed-in page, with links to the main ones. It
 * stays in view, except on phones. The breadcrumb is under it and scrolls away.
 */
export function AppHeader({ breadcrumb, search, actions, showAddSpool = true }: AppHeaderProps) {
  const { data: user } = useUser();
  const { data: workspace } = useWorkspace(useWorkspaceId() ?? '');
  const isPhone = useIsPhone();

  return (
    <>
      <header className={cx(styles.topBar, search ? styles.hasSearch : null)}>
        <div className={styles.left}>
          <Link to="/" className={styles.brandLink} aria-label="Filacrypt home">
            <BrandMark />
            <span className={styles.brandName}>Filacrypt</span>
          </Link>
          <nav aria-label="Main" className={styles.nav}>
            {PAGES.map(({ to, label }) => (
              <NavLink key={to} to={to} className={styles.navLink}>
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
        {search}
        <div className={styles.right}>
          {actions}
          {showAddSpool && canFilament(workspace, 'create') && (
            <Button to="/scan" icon={<PlusIcon />} className={styles.addSpool}>
              {isPhone ? <VisuallyHidden>Add spool</VisuallyHidden> : 'Add spool'}
            </Button>
          )}
          <NotificationBell />
          <ProfileMenu name={user?.name} email={user?.email} />
        </div>
      </header>
      {breadcrumb && <Breadcrumb items={breadcrumb} />}
    </>
  );
}
