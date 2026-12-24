import type { ComponentPropsWithRef, CSSProperties } from 'react';
import { cx } from '../utils/cx';
import styles from './ColorSwatch.module.css';

interface SwatchOwnProps {
  color: string;
  className?: string;
}

interface StaticSwatchProps extends SwatchOwnProps {
  pressed?: never;
}

interface ToggleSwatchProps
  extends SwatchOwnProps, Omit<ComponentPropsWithRef<'button'>, keyof SwatchOwnProps | 'type'> {
  /** Whether this color is currently picked. */
  pressed: boolean;
  /** Required: a color says nothing to a screen reader. */
  'aria-label': string;
}

export type ColorSwatchProps = StaticSwatchProps | ToggleSwatchProps;

/**
 * A filament's color. With `pressed` it's a toggle for picking that color;
 * without, a patch beside the spool's name.
 */
export function ColorSwatch({ color, className, ...rest }: ColorSwatchProps) {
  // The filament color is data, so it reaches CSS as a custom property.
  const style = { '--swatch': color } as CSSProperties;

  if (rest.pressed === undefined) {
    return <span className={cx(styles.swatch, styles.patch, className)} style={style} />;
  }
  const { pressed, ...button } = rest;
  return (
    <button
      {...button}
      type="button"
      aria-pressed={pressed}
      className={cx(styles.swatch, styles.toggle, className)}
      style={style}
    />
  );
}
