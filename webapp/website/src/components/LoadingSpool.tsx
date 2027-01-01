import { cx } from '../utils/cx';
import styles from './LoadingSpool.module.css';
import { VaultSpinner } from './VaultSpinner';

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
      <VaultSpinner size={size === 'lg' ? 180 : 24} className={styles.icon} />
      <p className={styles.message}>{message}</p>
    </div>
  );
}
