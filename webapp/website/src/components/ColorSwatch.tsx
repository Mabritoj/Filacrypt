import type { ComponentPropsWithRef, CSSProperties } from 'react';
import { cx } from '../utils/cx';
import { PencilIcon } from './icons';
import styles from './ColorSwatch.module.css';

interface SwatchOwnProps {
  color: string;
  className?: string;
}

interface StaticSwatchProps extends SwatchOwnProps {
  pressed?: never;
  onClick?: never;
  round?: boolean;
}

type ButtonProps = Omit<ComponentPropsWithRef<'button'>, keyof SwatchOwnProps | 'type'>;

interface EditSwatchProps extends SwatchOwnProps, ButtonProps {
  pressed?: never;
  /** Opens what changes the color. */
  onClick: () => void;
  /** Required: a color says nothing to a screen reader. */
  'aria-label': string;
}

interface ToggleSwatchProps extends SwatchOwnProps, ButtonProps {
  /** Whether this color is currently picked. */
  pressed: boolean;
  /** Required: a color says nothing to a screen reader. */
  'aria-label': string;
}

export type ColorSwatchProps = StaticSwatchProps | EditSwatchProps | ToggleSwatchProps;

/**
 * A filament's color, as a patch beside its name. With `onClick` it's a round
 * button with a pencil, for changing the color. With `pressed` it's a toggle for
 * picking that color.
 */
export function ColorSwatch({ color, className, ...rest }: ColorSwatchProps) {
  // The filament color is data, so it reaches CSS as a custom property.
  const style = { '--swatch': color } as CSSProperties;

  if (rest.pressed === undefined) {
    if (!rest.onClick) {
      return (
        <span
          className={cx(styles.swatch, styles.patch, rest.round && styles.round, className)}
          style={style}
        />
      );
    }
    return (
      <button
        {...rest}
        type="button"
        className={cx(styles.swatch, styles.patch, styles.round, styles.edit, className)}
        style={style}
      >
        <span className={styles.pencil}>
          <PencilIcon size={11} />
        </span>
      </button>
    );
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
