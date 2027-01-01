import { cx } from '../utils/cx';
import styles from './BrandMark.module.css';

export interface BrandMarkProps {
  size?: 'sm' | 'md';
  className?: string;
}

// The icons in `public/` are the same drawings on a dark tile. `favicon.svg`
// has the small one, for browser tabs.
const DRAWINGS = {
  md: {
    spool:
      'M19 2a16 30 0 1 1 0 60a16 30 0 1 1 0 -60ZM19 26a3.2 6 0 1 1 0 12a3.2 6 0 1 1 0 -12ZM19 9.2a2.56 4.8 0 1 1 0 9.6a2.56 4.8 0 1 1 0 -9.6ZM27.31 18.2a2.56 4.8 0 1 1 0 9.6a2.56 4.8 0 1 1 0 -9.6ZM27.31 36.2a2.56 4.8 0 1 1 0 9.6a2.56 4.8 0 1 1 0 -9.6ZM19 45.2a2.56 4.8 0 1 1 0 9.6a2.56 4.8 0 1 1 0 -9.6ZM10.69 36.2a2.56 4.8 0 1 1 0 9.6a2.56 4.8 0 1 1 0 -9.6ZM10.69 18.2a2.56 4.8 0 1 1 0 9.6a2.56 4.8 0 1 1 0 -9.6ZM42.75 2.83A15 29.5 0 1 1 42.75 61.17A15 29.5 0 0 0 42.75 2.83Z',
    filament:
      'M35.61 14.37C47.92 20.44 47.92 43.56 35.61 49.63A17.5 32 0 0 0 35.61 14.37ZM36.8 12.5H39C58 15 58 49 39 51.5H36.8C50.46 44.55 50.46 19.45 36.8 12.5Z',
  },
  /** Without the ring of holes, which would only blur. */
  sm: {
    spool:
      'M19 2a16 30 0 1 1 0 60a16 30 0 1 1 0 -60ZM19 19.5a6.5 12.5 0 1 1 0 25a6.5 12.5 0 1 1 0 -25ZM40.17 4.07A15 29.5 0 1 1 40.17 59.93A16 28 0 0 0 40.17 4.07Z',
    filament: 'M35.88 12.5H39C58 15 58 49 39 51.5H35.88A17.5 32 0 0 0 35.88 12.5Z',
  },
};

/**
 * The logo: a spool seen at an angle, whose ring of holes is also the ring of
 * bolts on a vault door. Decorative: put it inside a link or heading that
 * carries the "Filacrypt" name (as visible text or an aria-label), since the
 * wordmark next to it is hidden on narrow screens in some places.
 */
export function BrandMark({ size = 'md', className }: BrandMarkProps) {
  const { spool, filament } = DRAWINGS[size];
  return (
    <svg
      viewBox="0 0 64 64"
      className={cx(styles.mark, styles[size], className)}
      aria-hidden="true"
    >
      <path className={styles.spool} fillRule="evenodd" d={spool} />
      <path className={styles.filament} d={filament} />
    </svg>
  );
}
