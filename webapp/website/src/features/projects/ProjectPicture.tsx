import type { FileFilament } from '../../api/types';
import { ColorSwatch } from '../../components/ColorSwatch';
import { SpoolIcon } from '../../components/icons';
import { cx } from '../../utils/cx';
import styles from './ProjectPicture.module.css';

export interface ProjectPictureProps {
  picture?: string;
  /** Shown as colors when there's no picture. */
  filaments: Pick<FileFilament, 'colorHex'>[];
  size?: 'sm' | 'lg';
}

const MAX_COLORS = 6;

/** The picture from a print file, or else its colors. Decorative: the names are next to it. */
export function ProjectPicture({ picture, filaments, size = 'sm' }: ProjectPictureProps) {
  if (picture) return <img src={picture} alt="" className={cx(styles.frame, styles[size])} />;
  // Nothing to show yet.
  if (filaments.length === 0) {
    return (
      <span className={cx(styles.frame, styles.colors, styles.empty, styles[size])}>
        <SpoolIcon size={size === 'lg' ? 40 : 24} />
      </span>
    );
  }
  const colors = [...new Set(filaments.map(({ colorHex }) => colorHex ?? 'var(--color-chip)'))];
  return (
    <span className={cx(styles.frame, styles.colors, styles[size])} aria-hidden="true">
      {colors.slice(0, MAX_COLORS).map((color) => (
        <ColorSwatch key={color} color={color} className={styles.color} />
      ))}
    </span>
  );
}
