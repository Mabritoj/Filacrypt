import { useId, type ReactNode } from 'react';
import { Text } from '../../components/Text';
import { formatWeight, type WeightUnit } from '../../utils/units';
import type { MaterialSection } from './materialSections';
import { SpoolCard } from './SpoolCard';
import styles from './SpoolSection.module.css';

export interface SpoolSectionProps {
  section: MaterialSection;
  lowStockThresholdG: number;
  weightUnit: WeightUnit;
  /** A control at the end of the heading row. */
  action?: ReactNode;
}

/** One material's spools under a heading with its count and total weight. */
export function SpoolSection({
  section,
  lowStockThresholdG,
  weightUnit,
  action,
}: SpoolSectionProps) {
  const headingId = useId();

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <div className={styles.heading}>
        <Text variant="h2" id={headingId}>
          {section.title}
        </Text>
        <Text variant="bodySm" tone="muted" as="span">
          {section.count} {section.count === 1 ? 'spool' : 'spools'},{' '}
          {formatWeight(section.remainingWeightG, weightUnit)}
        </Text>
        {action && <div className={styles.action}>{action}</div>}
      </div>
      <div className={styles.grid}>
        {section.spools.map((spool) => (
          <SpoolCard
            key={spool.id}
            spool={spool}
            lowStockThresholdG={lowStockThresholdG}
            weightUnit={weightUnit}
            showMaterial={section.key === 'other'}
          />
        ))}
      </div>
    </section>
  );
}
