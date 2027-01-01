import { useState } from 'react';
import { cx } from '../utils/cx';
import { IconButton } from './IconButton';
import { MinusIcon, PlusIcon } from './icons';
import styles from './Stepper.module.css';

export interface StepperProps {
  /** Accessible name of the number, such as "Quantity". */
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max: number;
  className?: string;
}

/** A small whole number, changed one at a time with its buttons, or typed. */
export function Stepper({ label, value, onChange, min = 1, max, className }: StepperProps) {
  /** What is being typed, which can be nothing for a moment. */
  const [typed, setTyped] = useState<string>();

  function change(next: number) {
    setTyped(undefined);
    onChange(next);
  }

  function handleType(text: string) {
    setTyped(text);
    const next = Number(text);
    if (text && Number.isInteger(next) && next >= min && next <= max) onChange(next);
  }

  return (
    <div role="group" aria-label={label} className={cx(styles.stepper, className)}>
      <IconButton
        label={`One less, ${label}`}
        icon={<MinusIcon size={14} />}
        onClick={() => change(value - 1)}
        disabled={value <= min}
      />
      <input
        type="number"
        inputMode="numeric"
        aria-label={label}
        className={styles.value}
        value={typed ?? value}
        min={min}
        max={max}
        step={1}
        onChange={(event) => handleType(event.target.value)}
        onBlur={() => setTyped(undefined)}
      />
      <IconButton
        label={`One more, ${label}`}
        icon={<PlusIcon size={14} />}
        onClick={() => change(value + 1)}
        disabled={value >= max}
      />
    </div>
  );
}
