import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cx } from '../utils/cx';
import styles from './Checkbox.module.css';

export interface RadioProps extends Omit<
  ComponentPropsWithRef<'input'>,
  'type' | 'name' | 'children'
> {
  /** The same for every option of one question. */
  name: string;
  /** The visible label; clicking it picks the option. */
  children: ReactNode;
}

/**
 * One option of several, with room for more than a word or two. For a few
 * short options, use SegmentedControl. Group them in a `<fieldset>`.
 */
export function Radio({ children, className, ...rest }: RadioProps) {
  return (
    <label className={cx(styles.checkbox, className)}>
      <input type="radio" className={styles.input} {...rest} />
      <span>{children}</span>
    </label>
  );
}
