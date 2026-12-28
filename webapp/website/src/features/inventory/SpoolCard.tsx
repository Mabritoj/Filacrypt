import { Link } from 'react-router-dom';
import type { Spool } from '../../api/types';
import { Badge } from '../../components/Badge';
import { Card } from '../../components/Card';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { Text } from '../../components/Text';
import { humanizeEnum } from '../../utils/format';
import {
  formatTemperatureRange,
  formatWeight,
  type TemperatureUnit,
  type WeightUnit,
} from '../../utils/units';
import styles from './SpoolCard.module.css';

const USUAL_DIAMETER_MM = 1.75;

export interface SpoolCardProps {
  spool: Spool;
  lowStockThresholdG: number;
  weightUnit: WeightUnit;
  temperatureUnit: TemperatureUnit;
  /** Names the material, for a section that mixes several. */
  showMaterial?: boolean;
  /** The printer it is in, if any. */
  printerName?: string;
}

/**
 * A spool summary that links to its detail page. The drawing carries both the
 * filament color and how much is left; the line under it has what decides
 * whether this is the right spool for a print.
 */
export function SpoolCard({
  spool,
  lowStockThresholdG,
  weightUnit,
  temperatureUnit,
  showMaterial = false,
  printerName,
}: SpoolCardProps) {
  const isLow = spool.remainingWeightG < lowStockThresholdG;
  const percent =
    spool.netWeightG > 0 ? Math.round((spool.remainingWeightG / spool.netWeightG) * 100) : 0;
  const weight = formatWeight(spool.remainingWeightG, weightUnit);
  const finish = spool.tags[0] ? humanizeEnum(spool.tags[0]) : undefined;
  const nozzle =
    spool.minNozzleTempC && spool.maxNozzleTempC
      ? formatTemperatureRange(spool.minNozzleTempC, spool.maxNozzleTempC, temperatureUnit)
      : undefined;
  // Nearly everything is 1.75 mm, so the diameter only earns space when it isn't.
  const diameter =
    spool.filamentDiameterMm === USUAL_DIAMETER_MM ? undefined : `${spool.filamentDiameterMm} mm`;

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
        ...(finish ? [finish] : []),
        `${weight} left`,
        ...(isLow ? ['low stock'] : []),
        ...(printerName ? [`in ${printerName}`] : []),
      ].join(', ')}
    >
      <div className={styles.top}>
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
          {printerName && (
            <Badge variant="status" size="sm" className={styles.printer}>
              <span className={styles.printerName}>{printerName}</span>
            </Badge>
          )}
        </div>
      </div>
      {(finish || nozzle || diameter) && (
        <div className={styles.specs}>
          {finish && <span className={styles.finish}>{finish}</span>}
          {diameter && <span>{diameter}</span>}
          {nozzle && <span className={styles.nozzle}>{nozzle}</span>}
        </div>
      )}
    </Card>
  );
}
