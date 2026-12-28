import type { Spool } from '../../api/types';
import { Card } from '../../components/Card';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { Text } from '../../components/Text';
import { formatCalendarDate, formatDay } from '../../utils/format';
import { formatWeight, type WeightUnit } from '../../utils/units';
import styles from './SpoolOption.module.css';

export interface SpoolOptionProps {
  spool: Spool;
  /** Where it is now. */
  where?: string;
  /** Another spool looks the same, so say when this one was opened and its batch. */
  hasLookalike?: boolean;
  weightUnit: WeightUnit;
  /** Shown in place of the weight while this one is being chosen. */
  pendingLabel?: string;
  disabled?: boolean;
  onSelect: () => void;
}

/** One spool in a list to choose from. */
export function SpoolOption({
  spool,
  where,
  hasLookalike = false,
  weightUnit,
  pendingLabel,
  disabled,
  onSelect,
}: SpoolOptionProps) {
  const details = [`${spool.brand} ${spool.materialType}`, where];
  const identity = hasLookalike && [
    spool.openedAt
      ? `Opened ${formatCalendarDate(spool.openedAt)}`
      : `Added ${formatDay(spool.createdAt).replace('Today', 'today')}`,
    spool.batchLot && `batch ${spool.batchLot}`,
  ];

  return (
    <Card
      as="button"
      type="button"
      interactive
      tone="sunken"
      padding="none"
      className={styles.option}
      disabled={disabled}
      onClick={onSelect}
    >
      <SpoolGraphic
        colorHex={spool.colorHex ?? 'var(--color-chip)'}
        remainingWeightG={spool.remainingWeightG}
        netWeightG={spool.netWeightG}
        showScale={false}
        className={styles.spool}
      />
      <span className={styles.text}>
        <span className={styles.name}>{spool.materialName}</span>
        <Text variant="meta">{details.filter(Boolean).join(' · ')}</Text>
        {identity && <Text variant="meta">{identity.filter(Boolean).join(', ')}</Text>}
      </span>
      <span className={styles.weight}>
        {pendingLabel ?? formatWeight(spool.remainingWeightG, weightUnit)}
      </span>
    </Card>
  );
}
