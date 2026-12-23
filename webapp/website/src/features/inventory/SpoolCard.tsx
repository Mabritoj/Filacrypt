import { Link } from 'react-router-dom';
import type { Spool } from '../../api/types';
import { Badge } from '../../components/Badge';
import { Card } from '../../components/Card';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { Text } from '../../components/Text';
import { formatWeight, type WeightUnit } from '../../utils/units';
import styles from './SpoolCard.module.css';

export interface SpoolCardProps {
  spool: Spool;
  lowStockThresholdG: number;
  weightUnit?: WeightUnit;
  /** Names the material, for a section that mixes several. */
  showMaterial?: boolean;
}

/**
 * A spool summary that links to its detail page. The drawing carries both the
 * filament color and how much is left; everything else is on the detail page.
 */
export function SpoolCard({
  spool,
  lowStockThresholdG,
  weightUnit = 'g',
  showMaterial = false,
}: SpoolCardProps) {
  const isLow = spool.remainingWeightG < lowStockThresholdG;
  const percent =
    spool.netWeightG > 0 ? Math.round((spool.remainingWeightG / spool.netWeightG) * 100) : 0;
  const weight = formatWeight(spool.remainingWeightG, weightUnit);

  return (
    <Card
      as={Link}
      to={`/inventory/${spool.id}`}
      interactive
      padding="none"
      className={styles.card}
      // Name the link by what it opens and the one number people look for.
      aria-label={[
        spool.materialName,
        spool.brand,
        ...(showMaterial ? [spool.materialType] : []),
        `${weight} left`,
        ...(isLow ? ['low stock'] : []),
      ].join(', ')}
    >
      <SpoolGraphic
        colorHex={spool.colorHex ?? 'var(--color-chip)'}
        remainingWeightG={spool.remainingWeightG}
        netWeightG={spool.netWeightG}
        showScale={false}
        className={styles.spool}
      />
      <div className={styles.body}>
        <div className={styles.name}>{spool.materialName}</div>
        <Text variant="meta" as="div">
          {spool.brand}
        </Text>
        <div className={styles.remaining}>
          <span className={styles.weight}>{weight}</span>
          <Text variant="meta">{percent}%</Text>
          {showMaterial && <Badge size="sm">{spool.materialType}</Badge>}
          {isLow && (
            <Badge size="sm" tone="warning">
              Low
            </Badge>
          )}
        </div>
      </div>
    </Card>
  );
}
