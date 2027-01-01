import { cx } from '../utils/cx';
import styles from './VaultSpinner.module.css';

export interface VaultSpinnerProps {
  /** In pixels. A small one leaves out the bolts and the filament, which would only blur. */
  size?: number;
  className?: string;
}

/** From this size on there's room for everything. */
const DETAILED_FROM = 80;
const BOLTS = [0, 60, 120, 180, 240, 300];
const WINDINGS = [54, 60, 66];

/**
 * A spool as the door of a vault: its wheel turns and the bolts slide back.
 * Decorative, and the color comes from the text around it. To wait for data,
 * use `LoadingSpool`, which also says what is loading.
 */
export function VaultSpinner({ size = 24, className }: VaultSpinnerProps) {
  if (size < DETAILED_FROM) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={cx(styles.small, className)}
        aria-hidden="true"
      >
        <circle cx={12} cy={12} r={10} className={styles.rim} />
        <g className={styles.wheel}>
          <circle cx={12} cy={12} r={3.4} />
          {[0, 90, 180, 270].map((angle) => (
            <path key={angle} d="M12 8.6V5.4" transform={`rotate(${angle} 12 12)`} />
          ))}
        </g>
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      className={cx(styles.large, className)}
      aria-hidden="true"
    >
      <circle cx={100} cy={100} r={96} className={styles.rim} />
      {WINDINGS.map((r) => (
        <circle key={r} cx={100} cy={100} r={r} className={styles.winding} />
      ))}
      {BOLTS.map((angle) => (
        <g key={angle} transform={`rotate(${angle} 100 100)`}>
          <rect x={93} y={9} width={14} height={23} rx={5} className={styles.bolt} />
        </g>
      ))}
      <g className={styles.wheel}>
        <circle cx={100} cy={100} r={28} />
        {[0, 120, 240].map((angle) => (
          <path key={angle} d="M100 92V53" transform={`rotate(${angle} 100 100)`} />
        ))}
        <circle cx={100} cy={100} r={9} className={styles.hub} />
      </g>
    </svg>
  );
}
