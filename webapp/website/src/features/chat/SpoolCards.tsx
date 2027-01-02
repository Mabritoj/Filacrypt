import type { Spool } from '../../api/types';
import { usePreferences } from '../../api/user';
import { SpoolCard } from '../inventory/SpoolCard';
import { CardList } from './CardList';

export interface SpoolCardsProps {
  spools: Spool[];
  lowStockThresholdG: number;
  onShowAll: () => void;
}

/** The spools an answer is about. */
export function SpoolCards({ spools, lowStockThresholdG, onShowAll }: SpoolCardsProps) {
  const { weightUnit, temperatureUnit } = usePreferences();
  return (
    <CardList onShowAll={onShowAll}>
      {spools.map((spool) => (
        <SpoolCard
          key={spool.id}
          spool={spool}
          lowStockThresholdG={lowStockThresholdG}
          weightUnit={weightUnit}
          temperatureUnit={temperatureUnit}
        />
      ))}
    </CardList>
  );
}
