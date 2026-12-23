import { useUsageEvents } from '../../api/usageEvents';
import { usePreferences } from '../../api/user';
import type { Spool, UsageEvent, UserPreferences } from '../../api/types';
import { Card } from '../../components/Card';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Text } from '../../components/Text';
import { formatDay } from '../../utils/format';
import { formatExactWeight } from '../../utils/units';
import styles from './WeightHistory.module.css';

interface Entry {
  id: string;
  occurredAt: string;
  what: string;
  /** The weight it left. Unknown for a spool added before weights were recorded. */
  leftG?: number;
}

/** Newest first, ending with the day the spool was added. */
function toEntries(
  spool: Spool,
  events: UsageEvent[],
  weightUnit: UserPreferences['weightUnit'],
): Entry[] {
  const describe = ({ usedWeightG }: UsageEvent) => {
    if (usedWeightG === undefined) return 'Added';
    const grams = formatExactWeight(Math.abs(usedWeightG), weightUnit);
    return usedWeightG < 0 ? `Added back ${grams}` : `Used ${grams}`;
  };
  const entries: Entry[] = events
    .map((event) => ({
      id: event.id,
      occurredAt: event.occurredAt,
      what: describe(event),
      leftG: event.remainingWeightG,
    }))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  if (!events.some((event) => event.usedWeightG === undefined)) {
    entries.push({ id: 'added', occurredAt: spool.createdAt, what: 'Added' });
  }
  return entries;
}

export interface WeightHistoryProps {
  workspaceId: string;
  spool: Spool;
}

/** Every weight a spool has had, and what was used in between. */
export function WeightHistory({ workspaceId, spool }: WeightHistoryProps) {
  const { weightUnit } = usePreferences();
  const { data: events, isError } = useUsageEvents(workspaceId, spool.id);
  const usedG = (events ?? []).reduce((total, event) => total + (event.usedWeightG ?? 0), 0);

  return (
    <Card as="section" padding="none" className={styles.card}>
      <div className={styles.header}>
        <Text variant="title" as="h2">
          Weight history
        </Text>
        {usedG > 0 && (
          <Text variant="bodySm" tone="muted" as="span">
            {formatExactWeight(usedG, weightUnit)} used
          </Text>
        )}
      </div>
      {isError && (
        <div className={styles.error}>
          <ErrorMessage message="The history didn't load. Reload the page to try again." />
        </div>
      )}
      {events && (
        <ul className={styles.list}>
          {toEntries(spool, events, weightUnit).map(({ id, occurredAt, what, leftG }) => (
            <li key={id} className={styles.entry}>
              <Text tone="muted" as="time" dateTime={occurredAt}>
                {formatDay(occurredAt)}
              </Text>
              <Text as="span">{what}</Text>
              {leftG !== undefined && (
                <Text as="span" className={styles.left}>
                  {formatExactWeight(leftG, weightUnit)}
                </Text>
              )}
            </li>
          ))}
        </ul>
      )}
      {events?.length === 0 && (
        <Text variant="bodySm" tone="muted" as="p" className={styles.hint}>
          Each time you update the weight, it&apos;s added here.
        </Text>
      )}
    </Card>
  );
}
