import type { LoadedSlot, Printer, Spool } from '../../api/types';
import { Badge } from '../../components/Badge';
import { Card } from '../../components/Card';
import { PlusIcon } from '../../components/icons';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { Text } from '../../components/Text';
import { cx } from '../../utils/cx';
import { formatWeight, type WeightUnit } from '../../utils/units';
import { slotLabel } from './printers';
import styles from './SlotTile.module.css';

export interface SlotTileProps {
  printer: Printer;
  slot: number;
  /** What is in it, if anything. */
  loaded?: LoadedSlot;
  /** The spool that is in it. Missing for a moment when it was only just added. */
  spool?: Spool;
  lowStockThresholdG: number;
  weightUnit: WeightUnit;
  /** Leave out for someone who may only look: the tile isn't a button then. */
  onSelect?: () => void;
}

/**
 * One slot of a printer as one large button. The drawing shows the filament's
 * color and how much is left, and everything it shows is also written out.
 */
export function SlotTile({
  printer,
  slot,
  loaded,
  spool,
  lowStockThresholdG,
  weightUnit,
  onSelect,
}: SlotTileProps) {
  const label = slotLabel(printer, slot);
  const isLow = spool !== undefined && spool.remainingWeightG < lowStockThresholdG;
  const weight = spool && formatWeight(spool.remainingWeightG, weightUnit);
  const name = [
    label[0].toUpperCase() + label.slice(1),
    ...(spool
      ? [spool.materialName, spool.materialType, `${weight} left`, ...(isLow ? ['low stock'] : [])]
      : [loaded ? 'loaded' : 'empty']),
  ].join(', ');

  return (
    <Card
      {...(onSelect
        ? { as: 'button' as const, type: 'button' as const, onClick: onSelect, interactive: true }
        : { role: 'group' })}
      tone={loaded ? 'sunken' : 'empty'}
      padding="none"
      className={cx(styles.tile, !loaded && styles.empty)}
      aria-label={onSelect && !loaded ? `${name}. Load a spool` : name}
    >
      {printer.slotCount > 1 && <span className={styles.number}>{slot}</span>}
      {loaded ? (
        <>
          <SpoolGraphic
            colorHex={spool?.colorHex ?? 'var(--color-chip)'}
            remainingWeightG={spool?.remainingWeightG ?? 0}
            netWeightG={spool?.netWeightG ?? 0}
            showScale={false}
            className={styles.spool}
          />
          <span className={styles.info}>
            <span className={styles.name}>{spool?.materialName ?? 'Loading…'}</span>
            <Text variant="meta" className={styles.material}>
              {spool?.materialType}
            </Text>
          </span>
          {isLow && (
            <Badge size="sm" tone="warning" className={styles.low}>
              Low
            </Badge>
          )}
          <span className={styles.weight}>{weight}</span>
        </>
      ) : (
        <>
          {onSelect && (
            <span className={styles.plus}>
              <PlusIcon size={20} />
            </span>
          )}
          <span className={styles.info}>
            <span className={styles.name}>{onSelect ? 'Load a spool' : 'Empty'}</span>
          </span>
        </>
      )}
    </Card>
  );
}
