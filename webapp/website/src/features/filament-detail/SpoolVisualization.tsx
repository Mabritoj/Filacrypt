import { formatLength, formatWeight, type LengthUnit, type WeightUnit } from '../../utils/units';
import { Card } from '../../components/Card';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { Text } from '../../components/Text';
import styles from './SpoolVisualization.module.css';

export interface SpoolVisualizationProps {
  colorHex: string;
  remainingWeightG: number;
  netWeightG: number;
  totalLengthMm?: number;
  weightUnit?: WeightUnit;
  lengthUnit?: LengthUnit;
}

export function SpoolVisualization({
  colorHex,
  remainingWeightG,
  netWeightG,
  totalLengthMm,
  weightUnit = 'g',
  lengthUnit = 'm',
}: SpoolVisualizationProps) {
  const pct = netWeightG > 0 ? Math.round((remainingWeightG / netWeightG) * 100) : 0;
  const remainingLengthMm =
    totalLengthMm && netWeightG > 0 ? (remainingWeightG / netWeightG) * totalLengthMm : undefined;

  return (
    <Card padding="lg" className={styles.card}>
      <SpoolGraphic
        colorHex={colorHex}
        remainingWeightG={remainingWeightG}
        netWeightG={netWeightG}
        className={styles.spool}
      />

      <div className={styles.pctRow}>
        <span className={styles.pctValue}>{pct}%</span>
        <Text variant="label" className={styles.pctLabel}>
          Remaining
        </Text>
      </div>

      <div className={styles.stats}>
        <div className={styles.stat}>
          <div className={styles.statValue}>{formatWeight(remainingWeightG, weightUnit)}</div>
          <Text variant="label" as="div" className={styles.statLabel}>
            Weight
          </Text>
        </div>
        {remainingLengthMm !== undefined && (
          <div className={`${styles.stat} ${styles.statBordered}`}>
            <div className={styles.statValue}>{formatLength(remainingLengthMm, lengthUnit)}</div>
            <Text variant="label" as="div" className={styles.statLabel}>
              Length
            </Text>
          </div>
        )}
      </div>
    </Card>
  );
}
