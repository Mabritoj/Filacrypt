import { useState, type ReactElement } from 'react';
import { Button } from '../../components/Button';
import styles from './CardList.module.css';

/** How many there are before someone asks for the rest: the chat is a small panel. */
const SHOWN_AT_FIRST = 5;

export interface CardListProps {
  /** One card each. */
  children: ReactElement[];
  /** Called when the button for the rest is used, and so goes away. */
  onShowAll: () => void;
}

/** The cards under an answer: the first few, and the others for who wants them. */
export function CardList({ children, onShowAll }: CardListProps) {
  const [showsAll, setShowsAll] = useState(false);
  // A button for one more card would take the room of that card.
  const isLong = !showsAll && children.length > SHOWN_AT_FIRST + 1;

  return (
    <div className={styles.cards}>
      {isLong ? children.slice(0, SHOWN_AT_FIRST) : children}
      {isLong && (
        <Button
          variant="secondary"
          onClick={() => {
            setShowsAll(true);
            onShowAll();
          }}
        >
          Show all {children.length}
        </Button>
      )}
    </div>
  );
}
