import type { ComponentPropsWithRef } from 'react';
import { cx } from '../utils/cx';
import styles from './Chip.module.css';

export interface ChipProps extends Omit<ComponentPropsWithRef<'button'>, 'type'> {
  /** Whether this option is currently on. */
  pressed: boolean;
  /** `warning` for a needs-attention filter, such as low stock. */
  tone?: 'brand' | 'warning';
  /** `lg` lines up with a Button in the same row. */
  size?: 'md' | 'lg';
}

/**
 * A toggleable option, usually one of several in a filter row. It's a
 * button with `aria-pressed`, so each chip is independently on or off; for
 * one-of-many, use SegmentedControl. For a static label, use Badge.
 */
export function Chip({ pressed, tone = 'brand', size = 'md', className, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={cx(styles.chip, styles[tone], styles[size], className)}
      {...rest}
    />
  );
}
