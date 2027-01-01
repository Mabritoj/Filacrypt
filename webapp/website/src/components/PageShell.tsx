import type { ReactNode } from 'react';
import { cx } from '../utils/cx';
import styles from './PageShell.module.css';

export interface PageShellProps {
  children: ReactNode;
  /** Center the content and style it as a status message (loading, empty, not-found, ...). */
  centered?: boolean;
  /** Rendered above the centered content, outside the centering wrapper (e.g. AppHeader during a loading state). */
  header?: ReactNode;
  /**
   * As high as the window on a wide screen, for a page whose parts scroll on
   * their own. What is in `children` has to take the height that's left.
   */
  fitsWindow?: boolean;
}

export function PageShell({ children, centered, header, fitsWindow }: PageShellProps) {
  return (
    <div
      className={cx(styles.page, centered && styles.pageCentered, fitsWindow && styles.fitsWindow)}
    >
      <div className={`app-container ${styles.container}`}>
        {header}
        {centered ? <div className={styles.centered}>{children}</div> : children}
      </div>
    </div>
  );
}
