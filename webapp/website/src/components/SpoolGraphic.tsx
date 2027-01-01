import { useId } from 'react';
import { cx } from '../utils/cx';
import { HUB_RADIUS, scaleMarks, windingRadius } from '../utils/spoolGeometry';
import styles from './SpoolGraphic.module.css';

const CENTER = 200;
const FLANGE_HOLES = [30, 90, 150, 210, 270, 330];
const WINDING_LINES = [70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170];

export interface SpoolGraphicProps {
  /** Any CSS color; usually the filament's own `colorHex`. */
  colorHex: string;
  remainingWeightG: number;
  netWeightG: number;
  /** The gram scale across the flange. Turn off where the drawing is only decoration. */
  showScale?: boolean;
  /** Ink outlines, like the brand's pictures: for the landing and sign-in pages. */
  inked?: boolean;
  /** Layout only: set `max-width` here, the drawing scales to fit. */
  className?: string;
}

/**
 * A spool seen from the side, wound to match the filament left. The flange is
 * light in both themes so that dark filament never disappears into the card.
 * Decorative: show the weight as text next to it.
 */
export function SpoolGraphic({
  colorHex,
  remainingWeightG,
  netWeightG,
  showScale = true,
  inked = false,
  className,
}: SpoolGraphicProps) {
  const clipId = useId();
  const fractionOf = (grams: number) => (netWeightG > 0 ? grams / netWeightG : 0);
  const radius = windingRadius(fractionOf(remainingWeightG));

  return (
    <svg
      viewBox="0 0 400 400"
      className={cx(styles.spool, inked && styles.inked, className)}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx={CENTER} cy={CENTER} r={radius} />
        </clipPath>
      </defs>

      <circle cx={CENTER} cy={CENTER} r={196} className={styles.flange} />
      <circle cx={CENTER} cy={CENTER} r={190} className={styles.rim} />
      <g className={styles.opening}>
        {FLANGE_HOLES.map((angle) => (
          <circle
            key={angle}
            cx={CENTER + 124}
            cy={CENTER}
            r={26}
            transform={`rotate(${angle} ${CENTER} ${CENTER})`}
          />
        ))}
      </g>

      <circle cx={CENTER} cy={CENTER} r={radius} fill={colorHex} className={styles.winding} />
      <g clipPath={`url(#${clipId})`} className={styles.windingLines}>
        {WINDING_LINES.map((r) => (
          <circle key={r} cx={CENTER} cy={CENTER} r={r} />
        ))}
      </g>

      <circle cx={CENTER} cy={CENTER} r={HUB_RADIUS} className={styles.hub} />
      <circle cx={CENTER} cy={CENTER} r={24} className={styles.opening} />
      <g className={styles.spindle}>
        <circle cx={200} cy={158} r={6} />
        <circle cx={163.6} cy={221} r={6} />
        <circle cx={236.4} cy={221} r={6} />
      </g>

      {showScale && (
        <>
          <rect x={256} y={183} width={138} height={34} rx={6} className={styles.scale} />
          <g className={styles.marks}>
            {scaleMarks(netWeightG).map((mark) => {
              const x = CENTER + windingRadius(fractionOf(mark.grams));
              return (
                <g key={mark.grams}>
                  <path d={`M${x} 184v9`} />
                  <text x={x} y={209}>
                    {mark.label}
                  </text>
                </g>
              );
            })}
          </g>
          <path
            d="M-10 164h20L0 183z"
            transform={`translate(${CENTER + radius} 0)`}
            className={styles.scale}
          />
        </>
      )}
    </svg>
  );
}
