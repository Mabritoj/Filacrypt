import type { ReactNode } from 'react';
import { cx } from '../utils/cx';
import { Text } from './Text';
import styles from './Stat.module.css';

export interface StatProps {
  /** Sentence case -- it's displayed in caps by the label style. */
  label: string;
  value: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'default' | 'warning';
  className?: string;
}

/** A labelled value: a stat tile's contents, a spec in a list. Wrap it in a Card for a tile. */
export function Stat({ label, value, size = 'md', tone = 'default', className }: StatProps) {
  return (
    <div className={cx(styles.stat, styles[size], tone === 'warning' && styles.warning, className)}>
      <Text variant="label" tone={tone === 'warning' ? 'warning' : 'muted'}>
        {label}
      </Text>
      <span className={styles.value}>{value}</span>
    </div>
  );
}
