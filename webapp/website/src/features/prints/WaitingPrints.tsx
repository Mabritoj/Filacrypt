import { useId, useState } from 'react';
import { useWaitingPrints } from '../../api/prints';
import { usePreferences } from '../../api/user';
import type { WaitingPart } from '../../api/types';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Text } from '../../components/Text';
import { formatDayTime } from '../../utils/format';
import { formatUsedWeight } from '../../utils/units';
import { ChooseSpoolPanel } from './ChooseSpoolPanel';
import { printPlaceLabel } from './printText';
import styles from './WaitingPrints.module.css';

export interface WaitingPrintsProps {
  workspaceId: string;
  /** Whether to offer choosing a spool. */
  canUpdate: boolean;
}

/** Prints that used filament from a slot nobody loaded. Nothing when there are none. */
export function WaitingPrints({ workspaceId, canUpdate }: WaitingPrintsProps) {
  const headingId = useId();
  const { weightUnit } = usePreferences();
  const { data: waiting = [], isLoadingError, refetch } = useWaitingPrints(workspaceId);
  const [choosing, setChoosing] = useState<WaitingPart | null>(null);
  const printCount = new Set(waiting.map(({ printId }) => printId)).size;

  if (isLoadingError) {
    return (
      <div className={styles.error}>
        <ErrorMessage
          message="The prints that need a spool didn't load."
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  return (
    <>
      {waiting.length > 0 && (
        <Card as="section" padding="none" aria-labelledby={headingId} className={styles.card}>
          <Text variant="title" as="h2" id={headingId}>
            {printCount === 1 ? '1 print needs a spool' : `${printCount} prints need a spool`}
          </Text>
          <Text variant="bodySm" tone="muted" className={styles.why}>
            Filacrypt doesn&apos;t know which spool was used, so none lost any weight yet.
          </Text>
          <ul className={styles.list}>
            {waiting.map((part) => (
              <li key={`${part.printId}/${part.slot}`} className={styles.part}>
                <div className={styles.text}>
                  <Text as="p" className={styles.name}>
                    {part.name}
                  </Text>
                  <Text variant="meta" as="p">
                    {[
                      printPlaceLabel(part),
                      [formatUsedWeight(part.usedWeightG, weightUnit), part.materialType]
                        .filter(Boolean)
                        .join(' '),
                      formatDayTime(part.endedAt),
                    ].join(' · ')}
                  </Text>
                </div>
                {canUpdate && (
                  <Button
                    variant="secondary"
                    aria-label={`Choose spool for ${part.name}, ${printPlaceLabel(part)}`}
                    onClick={() => setChoosing(part)}
                  >
                    Choose spool
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {choosing && (
        <ChooseSpoolPanel
          workspaceId={workspaceId}
          print={choosing}
          onClose={() => setChoosing(null)}
        />
      )}
    </>
  );
}
