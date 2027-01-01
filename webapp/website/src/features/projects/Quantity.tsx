import { Stepper } from '../../components/Stepper';
import { Text } from '../../components/Text';
import { LIMITS } from '../../utils/limits';
import styles from './Quantity.module.css';

export interface QuantityProps {
  /** What is printed this often. */
  of: string;
  value: number;
  /** Leave out for someone who may only look. */
  onChange?: (value: number) => void;
}

/** How often something is printed. */
export function Quantity({ of, value, onChange }: QuantityProps) {
  if (!onChange) return value > 1 ? <Text variant="meta">Quantity {value}</Text> : null;
  return (
    <div className={styles.quantity}>
      <Text variant="meta" aria-hidden="true">
        Quantity
      </Text>
      <Stepper label={`Quantity, ${of}`} value={value} onChange={onChange} max={LIMITS.copies} />
    </div>
  );
}
