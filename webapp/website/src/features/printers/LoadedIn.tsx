import { useState } from 'react';
import { usePrinters, useUnloadSlot } from '../../api/printers';
import { useSpools } from '../../api/spools';
import type { Spool } from '../../api/types';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Text } from '../../components/Text';
import { findSpool, placeLabel } from './printers';
import { PlacePanel } from './PlacePanel';
import styles from './LoadedIn.module.css';

export interface LoadedInProps {
  workspaceId: string;
  spool: Spool;
  /** Whether to offer loading, moving and unloading it. */
  canUpdate: boolean;
}

/** Which printer a spool is in, and moving it from there. Nothing in a workspace without printers. */
export function LoadedIn({ workspaceId, spool, canUpdate }: LoadedInProps) {
  const { data: printers, isLoadingError } = usePrinters(workspaceId);
  const { data: spools = [] } = useSpools(workspaceId);
  const unloadSlot = useUnloadSlot(workspaceId);
  const [choosing, setChoosing] = useState(false);

  if (isLoadingError) {
    return <ErrorMessage message="Something went wrong checking which printer this spool is in." />;
  }
  if (!printers || printers.length === 0) return null;

  const place = findSpool(printers, spool.id);
  const isUsable = spool.status !== 'empty' && spool.status !== 'archived';

  return (
    <Card as="section" aria-label="Loaded in" padding="none" className={styles.strip}>
      <div className={styles.line}>
        <div className={styles.place}>
          <Text variant="bodySm" tone="muted" as="p">
            Loaded in
          </Text>
          <Text as="p" className={styles.name}>
            {place ? placeLabel(place.printer, place.slot) : 'Not in a printer'}
          </Text>
        </div>
        {canUpdate && (place || isUsable) && (
          <div className={styles.actions}>
            {isUsable && (
              <Button
                variant="secondary"
                onClick={() => setChoosing(true)}
                disabled={unloadSlot.isPending}
              >
                {place ? 'Move' : 'Load'}
              </Button>
            )}
            {place && (
              <Button
                variant="secondary"
                loading={unloadSlot.isPending}
                onClick={() =>
                  unloadSlot.mutate({
                    printerId: place.printer.id,
                    slot: place.slot,
                    expectedSpoolId: spool.id,
                  })
                }
              >
                Unload
              </Button>
            )}
          </div>
        )}
      </div>
      {unloadSlot.isError && <ErrorMessage message={unloadSlot.error.message} />}
      {choosing && (
        <PlacePanel
          workspaceId={workspaceId}
          spool={spool}
          printers={printers}
          spools={spools}
          onClose={() => setChoosing(false)}
        />
      )}
    </Card>
  );
}
