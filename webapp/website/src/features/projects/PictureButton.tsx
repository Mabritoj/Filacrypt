import { Card } from '../../components/Card';
import { ModelIcon, SpoolIcon } from '../../components/icons';
import spinStyles from '../../components/spoolSpin.module.css';
import { cx } from '../../utils/cx';
import type { Picture } from './model/pictures';
import styles from './PictureButton.module.css';

export interface PictureButtonProps {
  picture: Picture;
  label: string;
  /** Whether it's what the 3D view shows. */
  isPressed: boolean;
  onClick: () => void;
}

/** A small picture of a part of a model, which shows that part in the 3D view. */
export function PictureButton({ picture, label, isPressed, onClick }: PictureButtonProps) {
  if (picture.state === 'drawing') {
    return (
      <span className={cx(styles.show, styles.drawing)} aria-hidden="true">
        <SpoolIcon size={26} className={spinStyles.spin} />
      </span>
    );
  }
  return (
    <span className={styles.show}>
      <Card
        as="button"
        type="button"
        tone="sunken"
        padding="none"
        interactive
        aria-pressed={isPressed}
        aria-label={label}
        title="Show in 3D"
        onClick={onClick}
        className={styles.button}
      >
        {picture.state === 'drawn' ? (
          <img src={picture.url} alt="" className={styles.picture} />
        ) : (
          <ModelIcon size={28} className={styles.closed} />
        )}
      </Card>
      {/* Says that there's more to see. Without a picture, the same icon is there already. */}
      {picture.state === 'drawn' && (
        <span className={styles.hint} data-active={isPressed}>
          <ModelIcon size={15} />
        </span>
      )}
    </span>
  );
}
