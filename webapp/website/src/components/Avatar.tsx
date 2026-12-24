import { cx } from '../utils/cx';
import styles from './Avatar.module.css';

export interface AvatarProps {
  /** Whose it is. The first letter is shown; name the person in text or a label beside it. */
  name: string;
  size?: 'sm' | 'lg';
  className?: string;
}

/** A person's initial on the brand color. */
export function Avatar({ name, size = 'sm', className }: AvatarProps) {
  return (
    <span className={cx(styles.avatar, styles[size], className)} aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
