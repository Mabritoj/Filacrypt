import { useId } from 'react';
import { useLoadSpool } from '../../api/printers';
import { useSpools } from '../../api/spools';
import type { Printer, Spool } from '../../api/types';
import { Card } from '../../components/Card';
import { SidePanel } from '../../components/SidePanel';
import { SpoolGraphic } from '../../components/SpoolGraphic';
import { Text } from '../../components/Text';
import { slotLabel } from './printers';
import styles from './PlacePanel.module.css';

export interface PlacePanelProps {
  workspaceId: string;
  spool: Spool;
  printers: Printer[];
  onClose: () => void;
}

/** Chooses the printer and slot for a spool: one tap loads it there and closes the panel. */
export function PlacePanel({ workspaceId, spool, printers, onClose }: PlacePanelProps) {
  const loadSpool = useLoadSpool(workspaceId);
  const { data: spools = [] } = useSpools(workspaceId);
  const spoolsById = new Map(spools.map((item) => [item.id, item]));

  return (
    <SidePanel
      title={`Load ${spool.materialName}`}
      onClose={onClose}
      closeOnEscape={!loadSpool.isPending}
      closeOnBackdropClick={!loadSpool.isPending}
      error={loadSpool.error?.message}
    >
      <div className={styles.printers}>
        <Text tone="muted">A spool that is in the slot now is unloaded.</Text>
        {printers.map((printer) => (
          <PrinterSlots
            key={printer.id}
            printer={printer}
            spool={spool}
            spoolsById={spoolsById}
            pendingSlot={
              loadSpool.isPending && loadSpool.variables.printerId === printer.id
                ? loadSpool.variables.slot
                : undefined
            }
            disabled={loadSpool.isPending}
            onSelect={(slot, expectedSpoolId) =>
              loadSpool.mutate(
                { printerId: printer.id, slot, expectedSpoolId, spoolId: spool.id },
                { onSuccess: onClose },
              )
            }
          />
        ))}
      </div>
    </SidePanel>
  );
}

interface PrinterSlotsProps {
  printer: Printer;
  /** The spool that is looking for a place. */
  spool: Spool;
  spoolsById: Map<string, Spool>;
  pendingSlot?: number;
  disabled: boolean;
  onSelect: (slot: number, currentSpoolId: string | null) => void;
}

function PrinterSlots({
  printer,
  spool,
  spoolsById,
  pendingSlot,
  disabled,
  onSelect,
}: PrinterSlotsProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId}>
      <Text variant="title" as="h3" id={headingId} className={styles.printerName}>
        {printer.name}
      </Text>
      <ul className={styles.slots}>
        {Array.from({ length: printer.slotCount }, (_, index) => {
          const slot = index + 1;
          const currentId = printer.slots.find((item) => item.slot === slot)?.spoolId ?? null;
          const current = currentId === null ? undefined : spoolsById.get(currentId);
          const isHere = currentId === spool.id;
          const label = slotLabel(printer, slot);
          return (
            <li key={slot}>
              <Card
                as="button"
                type="button"
                interactive
                tone={currentId ? 'sunken' : 'empty'}
                padding="none"
                className={styles.slot}
                disabled={disabled || isHere}
                onClick={() => onSelect(slot, currentId)}
              >
                {current && (
                  <SpoolGraphic
                    colorHex={current.colorHex ?? 'var(--color-chip)'}
                    remainingWeightG={current.remainingWeightG}
                    netWeightG={current.netWeightG}
                    showScale={false}
                    className={styles.spool}
                  />
                )}
                <span className={styles.text}>
                  <span className={styles.name}>{label[0].toUpperCase() + label.slice(1)}</span>
                  <Text variant="meta">
                    {pendingSlot === slot
                      ? 'Loading…'
                      : isHere
                        ? 'Here now'
                        : (current?.materialName ?? (currentId ? 'A spool' : 'Empty'))}
                  </Text>
                </span>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
