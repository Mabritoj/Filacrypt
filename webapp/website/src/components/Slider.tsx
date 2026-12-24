import { useRef, type ComponentPropsWithRef, type CSSProperties } from 'react';
import { cx } from '../utils/cx';
import { useFieldControlProps } from './fieldContext';
import styles from './Slider.module.css';

export interface SliderProps extends Omit<
  ComponentPropsWithRef<'input'>,
  'type' | 'value' | 'min' | 'max' | 'onChange'
> {
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  /** The value as it should be read out, e.g. "848 g". */
  valueText?: string;
  /** Shown under the two ends. */
  minLabel?: string;
  maxLabel?: string;
}

/**
 * Picks a number along a line, for when seeing it move matters more than
 * typing it. Name it with a Field or `aria-label`. The row is 44px tall, so
 * the thumb is easy to grab on a touchscreen; pair it with buttons for one
 * step up and down where the exact number matters.
 */
export function Slider({
  value,
  min = 0,
  max,
  onChange,
  valueText,
  minLabel,
  maxLabel,
  className,
  ...rest
}: SliderProps) {
  const props = useFieldControlProps(rest);
  const valueAtTouch = useRef(value);
  const fraction = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;

  return (
    <div className={cx(styles.root, className)}>
      <input
        {...props}
        type="range"
        min={min}
        max={max}
        value={value}
        aria-valuetext={valueText}
        className={styles.input}
        style={{ '--fill': `${fraction * 100}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerDown={(event) => {
          valueAtTouch.current = value;
          props.onPointerDown?.(event);
        }}
        onPointerCancel={(event) => {
          // The touch turned out to be a scroll that started on the slider,
          // which had already jumped to the finger. Put it back.
          onChange(valueAtTouch.current);
          props.onPointerCancel?.(event);
        }}
      />
      {(minLabel || maxLabel) && (
        <div className={styles.ends} aria-hidden="true">
          <span>{minLabel}</span>
          <span>{maxLabel}</span>
        </div>
      )}
    </div>
  );
}
