import { useState } from 'react';
import type { Spool } from '../../api/types';
import { usePreferences } from '../../api/user';
import { Button } from '../../components/Button';
import { SpoolCard } from '../inventory/SpoolCard';
import styles from './SpoolCards.module.css';

/** How many there are before someone asks for the rest: the chat is a small panel. */
const SHOWN_AT_FIRST = 5;

export interface SpoolCardsProps {
  spools: Spool[];
  lowStockThresholdG: number;
  /** Called when the button for the rest is used, and so goes away. */
  onShowAll: () => void;
}

/** The spools under an answer: the first few, and the others for who wants them. */
export function SpoolCards({ spools, lowStockThresholdG, onShowAll }: SpoolCardsProps) {
  const [showsAll, setShowsAll] = useState(false);
  const { weightUnit, temperatureUnit } = usePreferences();
  // A button for one more card would take the room of that card.
  const isLong = spools.length > SHOWN_AT_FIRST + 1;

  return (
    <div className={styles.cards}>
      {(isLong && !showsAll ? spools.slice(0, SHOWN_AT_FIRST) : spools).map((spool) => (
        <SpoolCard
          key={spool.id}
          spool={spool}
          lowStockThresholdG={lowStockThresholdG}
          weightUnit={weightUnit}
          temperatureUnit={temperatureUnit}
        />
      ))}
      {isLong && !showsAll && (
        <Button
          variant="secondary"
          onClick={() => {
            setShowsAll(true);
            onShowAll();
          }}
        >
          Show all {spools.length}
        </Button>
      )}
    </div>
  );
}
