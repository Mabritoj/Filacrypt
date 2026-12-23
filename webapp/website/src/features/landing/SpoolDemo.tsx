import { useState, type CSSProperties } from 'react';
import { Badge } from '../../components/Badge';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { formatLength, formatWeight } from '../../utils/units';
import { SAMPLE_FILAMENTS, SAMPLE_NET_WEIGHT_G, type SampleFilament } from './sampleFilaments';
import { plaLengthMm } from './plaLength';
import styles from './SpoolDemo.module.css';

const START_WEIGHT_G = 720;
const LOW_STOCK_G = 150;

export interface SpoolDemoProps {
  filament: SampleFilament;
  onFilamentChange: (filament: SampleFilament) => void;
}

/** The hero's working spool: use some filament and the winding shrinks to match. */
export function SpoolDemo({ filament, onFilamentChange }: SpoolDemoProps) {
  const [grams, setGrams] = useState(START_WEIGHT_G);
  const percent = Math.round((grams / SAMPLE_NET_WEIGHT_G) * 100);

  return (
    <div className={styles.card}>
      <SpoolGraphic
        colorHex={filament.colorHex}
        remainingWeightG={grams}
        netWeightG={SAMPLE_NET_WEIGHT_G}
        className={styles.spool}
      />

      <div className={styles.readout}>
        <div>
          <div className={styles.name}>{filament.name}</div>
          <div className={styles.meta}>Prusament PLA</div>
          {grams < LOW_STOCK_G && (
            <Badge variant="status" tone="warning" size="lg" className={styles.lowStock}>
              Low stock
            </Badge>
          )}
        </div>
        <div className={styles.stats}>
          <div className={styles.weight}>{formatWeight(grams, 'g')}</div>
          <div className={styles.meta}>
            {percent}% left, {formatLength(plaLengthMm(grams), 'm')}
          </div>
        </div>
      </div>

      <div className={styles.controls}>
        <label className={styles.slider}>
          Drag to use some filament
          <input
            type="range"
            min={0}
            max={SAMPLE_NET_WEIGHT_G}
            step={5}
            value={grams}
            aria-valuetext={formatWeight(grams, 'g')}
            onChange={(event) => setGrams(Number(event.target.value))}
          />
        </label>
        <div className={styles.swatches} role="group" aria-label="Filament color">
          {SAMPLE_FILAMENTS.map((option) => (
            <button
              key={option.name}
              type="button"
              className={styles.swatch}
              aria-label={option.name}
              aria-pressed={option.name === filament.name}
              onClick={() => onFilamentChange(option)}
            >
              <span
                className={styles.swatchDot}
                style={{ '--swatch': option.colorHex } as CSSProperties}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
