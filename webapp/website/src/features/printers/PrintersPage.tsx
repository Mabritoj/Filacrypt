import { useMemo, useState } from 'react';
import { useDeletePrinter, usePrinters } from '../../api/printers';
import { useSpools } from '../../api/spools';
import { usePreferences } from '../../api/user';
import { useWorkspace } from '../../api/workspace';
import type { Printer } from '../../api/types';
import { AppHeader } from '../../components/AppHeader';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { ErrorMessage } from '../../components/ErrorMessage';
import { PlusIcon } from '../../components/icons';
import { PageShell } from '../../components/PageShell';
import { Text } from '../../components/Text';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { canFilament, isOwnerOrAdmin } from '../../utils/permissions';
import { LogPrintPanel } from '../prints/LogPrintPanel';
import { WaitingPrints } from '../prints/WaitingPrints';
import { LoadPanel } from './LoadPanel';
import { PrinterDialog } from './PrinterDialog';
import { PrinterRow } from './PrinterRow';
import styles from './PrintersPage.module.css';

/** What is open on top of the page. Printers go by ID, so what's shown follows a refetch. */
type Open =
  | { kind: 'add' }
  | { kind: 'edit'; printerId: string }
  | { kind: 'remove'; printerId: string }
  | { kind: 'log'; printerId: string }
  | { kind: 'slot'; printerId: string; slot: number };

/** What is loaded in every printer, and where to change it. */
export function PrintersPage() {
  const workspaceId = useWorkspaceId() ?? '';
  const preferences = usePreferences();
  const printersQuery = usePrinters(workspaceId);
  const spoolsQuery = useSpools(workspaceId);
  const workspaceQuery = useWorkspace(workspaceId);
  const deletePrinter = useDeletePrinter(workspaceId);
  const [open, setOpen] = useState<Open | null>(null);

  const spoolsById = useMemo(
    () => new Map((spoolsQuery.data ?? []).map((spool) => [spool.id, spool])),
    [spoolsQuery.data],
  );

  const { data: printers } = printersQuery;
  const { data: spools } = spoolsQuery;
  const { data: workspace } = workspaceQuery;

  if (printersQuery.isLoadingError || spoolsQuery.isLoadingError || workspaceQuery.isError) {
    return (
      <PageShell centered header={<AppHeader />}>
        <ErrorMessage message="Something went wrong loading your printers." />
      </PageShell>
    );
  }

  if (!printers || !spools || !workspace) {
    return (
      <PageShell>
        <AppHeader />
        <Text variant="h1">Printers</Text>
        <VisuallyHidden role="status">Loading printers…</VisuallyHidden>
        <div className={styles.printers} aria-hidden="true">
          {[1, 2, 3].map((key) => (
            <Card key={key} padding="none" className={styles.placeholder} />
          ))}
        </div>
      </PageShell>
    );
  }

  const canManage = isOwnerOrAdmin(workspace);
  const canLoad = canFilament(workspace, 'update');
  const { lowStockThresholdG } = workspace;
  const addButton = (
    <Button
      variant={printers.length === 0 ? 'primary' : 'secondary'}
      icon={<PlusIcon />}
      onClick={() => setOpen({ kind: 'add' })}
    >
      Add printer
    </Button>
  );

  const slotCount = printers.reduce((sum, printer) => sum + printer.slotCount, 0);
  const loadedIds = printers.flatMap((printer) => printer.slots.map(({ spoolId }) => spoolId));
  const lowCount = loadedIds.filter(
    (id) => (spoolsById.get(id)?.remainingWeightG ?? Infinity) < lowStockThresholdG,
  ).length;

  const openPrinter: Printer | undefined =
    open && open.kind !== 'add' ? printers.find(({ id }) => id === open.printerId) : undefined;
  const close = () => setOpen(null);

  return (
    <PageShell>
      <AppHeader />

      <div className={styles.titleRow}>
        <div>
          <Text variant="h1">Printers</Text>
          {printers.length > 0 && (
            <Text variant="bodySm" tone="muted" className={styles.summary}>
              {loadedIds.length} of {slotCount} {slotCount === 1 ? 'slot' : 'slots'} loaded
              {lowCount > 0 && `, ${lowCount} running low`}
            </Text>
          )}
        </div>
        {canManage && printers.length > 0 && addButton}
      </div>

      <WaitingPrints workspaceId={workspaceId} canUpdate={canLoad} />

      {printers.length === 0 ? (
        <EmptyState title="No printers yet" action={canManage && addButton}>
          {canManage
            ? 'Add a printer to keep track of which spool is loaded in it.'
            : 'An owner or admin of this workspace can add one.'}
        </EmptyState>
      ) : (
        <div className={styles.printers}>
          {printers.map((printer) => {
            const { id: printerId } = printer;
            return (
              <PrinterRow
                key={printerId}
                printer={printer}
                spoolsById={spoolsById}
                lowStockThresholdG={lowStockThresholdG}
                weightUnit={preferences.weightUnit}
                onSelectSlot={
                  canLoad ? (slot) => setOpen({ kind: 'slot', printerId, slot }) : undefined
                }
                onLogPrint={canLoad ? () => setOpen({ kind: 'log', printerId }) : undefined}
                onEdit={canManage ? () => setOpen({ kind: 'edit', printerId }) : undefined}
                onRemove={
                  canManage
                    ? () => {
                        deletePrinter.reset();
                        setOpen({ kind: 'remove', printerId });
                      }
                    : undefined
                }
              />
            );
          })}
        </div>
      )}

      {open?.kind === 'add' && <PrinterDialog workspaceId={workspaceId} onClose={close} />}
      {open?.kind === 'edit' && openPrinter && (
        <PrinterDialog workspaceId={workspaceId} printer={openPrinter} onClose={close} />
      )}
      {open?.kind === 'remove' && openPrinter && (
        <ConfirmDialog
          title={`Remove ${openPrinter.name}?`}
          confirmLabel="Remove printer"
          pendingLabel="Removing…"
          pending={deletePrinter.isPending}
          error={deletePrinter.error?.message}
          onConfirm={() => deletePrinter.mutate(openPrinter.id, { onSuccess: close })}
          onCancel={close}
        >
          <p>
            {openPrinter.slots.length > 0 && 'Its spools are unloaded and keep their weight. '}
            Adding it again later makes a new printer.
          </p>
        </ConfirmDialog>
      )}
      {open?.kind === 'log' && openPrinter && (
        <LogPrintPanel
          workspaceId={workspaceId}
          printer={openPrinter}
          spoolsById={spoolsById}
          onClose={close}
        />
      )}
      {open?.kind === 'slot' && openPrinter && (
        <LoadPanel
          workspaceId={workspaceId}
          printer={openPrinter}
          slot={open.slot}
          printers={printers}
          spools={spools}
          canAddSpool={canFilament(workspace, 'create')}
          onClose={close}
        />
      )}
    </PageShell>
  );
}
