import type { ReactNode } from 'react';
import { ChevronDownIcon } from './icons';
import { Text } from './Text';
import styles from './Disclosure.module.css';

export interface DisclosureProps {
  title: string;
  /** What's inside, in a few words, so it needn't be opened to find out. */
  summary?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

/** A row that unfolds. Its content stays mounted while folded, so inputs keep their values. */
export function Disclosure({ title, summary, open, onOpenChange, children }: DisclosureProps) {
  return (
    <details
      className={styles.root}
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
    >
      <summary className={styles.header}>
        <Text variant="title" as="span">
          {title}
        </Text>
        <Text variant="bodySm" tone="muted" as="span" className={styles.summary}>
          {summary}
        </Text>
        <ChevronDownIcon className={styles.chevron} />
      </summary>
      <div className={styles.body}>{children}</div>
    </details>
  );
}
