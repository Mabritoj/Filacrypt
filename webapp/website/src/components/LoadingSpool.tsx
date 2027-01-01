import { cx } from '../utils/cx';
import { SpoolIcon } from './icons';
import styles from './LoadingSpool.module.css';
import spinStyles from './spoolSpin.module.css';

export interface LoadingSpoolProps {
  /** What is loading, e.g. "Loading projects…". Also announced to screen readers. */
  message: string;
  /** `lg` for a whole page (in a centered `PageShell`), `sm` for a part of one, in its place. */
  size?: 'sm' | 'lg';
  className?: string;
}

/** Something is on its way. Every wait for data looks like this, so none looks stuck. */
export function LoadingSpool({ message, size = 'lg', className }: LoadingSpoolProps) {
  return (
    <div className={cx(styles.wrap, styles[size], className)} role="status">
      <SpoolIcon size={size === 'lg' ? 180 : 24} className={cx(styles.icon, spinStyles.spin)} />
      <p className={styles.message}>{message}</p>
    </div>
  );
}
