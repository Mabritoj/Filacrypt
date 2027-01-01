import { useState } from 'react';
import { ApiError } from '../../api/client';
import { useLoadSpool, useSlot, useUnloadSlot } from '../../api/printers';
import { usePreferences } from '../../api/user';
import type { Printer, Spool } from '../../api/types';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { LoadingSpool } from '../../components/LoadingSpool';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SidePanel } from '../../components/SidePanel';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { Text } from '../../components/Text';
import { formatWeight } from '../../utils/units';
import { placeLabel } from './printers';
import { SpoolPicker } from './SpoolPicker';
import { groupByPlace, useSpoolChoices, type SpoolChoice } from './useSpoolChoices';
import styles from './LoadPanel.module.css';

export interface LoadPanelProps {
  workspaceId: string;
  printer: Printer;
  slot: number;
  printers: Printer[];
  spools: Spool[];
  canAddSpool: boolean;
  onClose: () => void;
}

/** Chooses the spool for a slot: one tap on a spool loads it and closes the panel. */
export function LoadPanel({
  workspaceId,
  printer,
  slot,
  printers,
  spools,
  canAddSpool,
  onClose,
}: LoadPanelProps) {
  const { weightUnit } = usePreferences();
  const slotQuery = useSlot(workspaceId, printer.id, slot);
  const loadSpool = useLoadSpool(workspaceId);
  const unloadSlot = useUnloadSlot(workspaceId);
  /** A spool that is in another slot, until the person confirms taking it from there. */
  const [taking, setTaking] = useState<SpoolChoice | null>(null);

  const loaded = printer.slots.find((item) => item.slot === slot);
  const current = loaded && spools.find(({ id }) => id === loaded.spoolId);
  const place = placeLabel(printer, slot);
  const target = { printerId: printer.id, slot, expectedSpoolId: loaded?.spoolId ?? null };
  const pending = loadSpool.isPending || unloadSlot.isPending;
  const error = loadSpool.error ?? unloadSlot.error;
  // The printers were read again by now, so this can say what's there instead.
  const message =
    error instanceof ApiError && error.code === 'SLOT_CHANGED'
      ? `This ${printer.slotWord} was just changed. ${
          loaded ? `It has ${current?.materialName ?? 'another spool'} now.` : "It's empty now."
        }`
      : error?.message;

  const choices = useSpoolChoices({
    spools,
    printers,
    group: groupByPlace(
      `Used in this ${printer.slotWord} before`,
      slotQuery.data?.recentSpoolIds ?? [],
    ),
    exceptId: loaded?.spoolId,
  });

  function load({ spool }: SpoolChoice) {
    unloadSlot.reset();
    loadSpool.mutate({ ...target, spoolId: spool.id }, { onSuccess: onClose });
  }

  function unload() {
    loadSpool.reset();
    unloadSlot.mutate(target, { onSuccess: onClose });
  }

  return (
    <>
      <SidePanel
        title={place}
        onClose={onClose}
        closeOnEscape={!pending}
        closeOnBackdropClick={!pending}
        error={message}
      >
        <div className={styles.body}>
          {loaded && (
            <Card tone="sunken" padding="none" className={styles.current}>
              {current && (
                <SpoolGraphic
                  colorHex={current.colorHex ?? 'var(--color-chip)'}
                  remainingWeightG={current.remainingWeightG}
                  netWeightG={current.netWeightG}
                  showScale={false}
                  className={styles.spool}
                />
              )}
              <div className={styles.currentText}>
                <Text variant="meta" as="p">
                  Loaded now
                </Text>
                <Text as="p" className={styles.currentName}>
                  {current
                    ? `${current.materialName}, ${formatWeight(current.remainingWeightG, weightUnit)}`
                    : 'A spool'}
                </Text>
              </div>
              <div className={styles.currentActions}>
                <Button variant="ghost" size="sm" to={`/inventory/${loaded.spoolId}`}>
                  Open spool
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={unload}
                  loading={unloadSlot.isPending}
                  disabled={loadSpool.isPending}
                >
                  Unload
                </Button>
              </div>
            </Card>
          )}
          {/* Which spools come first depends on this, and a list that reorders under a finger misfires. */}
          {slotQuery.isPending ? (
            <LoadingSpool message="Loading spools…" size="sm" />
          ) : (
            <SpoolPicker
              choices={choices}
              weightUnit={weightUnit}
              canAddSpool={canAddSpool}
              pendingId={
                loadSpool.isPending
                  ? loadSpool.variables.spoolId
                  : unloadSlot.isPending
                    ? loaded?.spoolId
                    : undefined
              }
              pendingLabel="Loading…"
              onSelect={(choice) => (choice.isLoaded ? setTaking(choice) : load(choice))}
            />
          )}
        </div>
      </SidePanel>

      {taking && (
        <ConfirmDialog
          title={`Move ${taking.spool.materialName}?`}
          confirmLabel="Move it"
          tone="primary"
          onConfirm={() => {
            setTaking(null);
            load(taking);
          }}
          onCancel={() => setTaking(null)}
        >
          <p>
            It&apos;s in {taking.where} now. That will be empty once it&apos;s in {place}.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
