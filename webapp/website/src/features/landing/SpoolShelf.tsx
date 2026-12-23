import type { CSSProperties } from 'react';
import { SHELF_SPOOLS } from './sampleFilaments';
import styles from './SpoolShelf.module.css';

/** Decorative row of spools seen edge-on, each at a different fill level. */
export function SpoolShelf() {
  return (
    <div className={styles.shelf} aria-hidden="true">
      {SHELF_SPOOLS.map(({ colorHex, percent }, index) => (
        <div key={index} className={styles.spool}>
          <span
            className={styles.winding}
            style={{ '--filament': colorHex, '--fill': `${percent}%` } as CSSProperties}
          />
        </div>
      ))}
    </div>
  );
}
