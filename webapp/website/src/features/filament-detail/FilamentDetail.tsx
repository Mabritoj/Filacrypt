import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useDeleteSpool, useSpool } from '../../api/spools';
import { useWorkspace } from '../../api/workspace';
import { AppHeader } from '../../components/AppHeader';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { LoadError } from '../../components/LoadError';
import { LoadingSpool } from '../../components/LoadingSpool';
import { PageShell } from '../../components/PageShell';
import { useIsPhone } from '../../hooks/useMediaQuery';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { canFilament } from '../../utils/permissions';
import { retryFailed } from '../../utils/retryFailed';
import { hasBlankDetails } from './blankDetails';
import { EditSpoolPanel } from './EditSpoolPanel';
import { SpoolDetails } from './SpoolDetails';
import { LoadedIn } from '../printers/LoadedIn';
import { UsageHistory } from '../prints/UsageHistory';
import type { SpoolField } from '../spool-form/spoolForm';
import { SpoolSummary } from './SpoolSummary';
import { TagStrip } from './TagStrip';
import styles from './FilamentDetail.module.css';

const INVENTORY = { label: 'Inventory', to: '/inventory' };

export function FilamentDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const workspaceId = useWorkspaceId() ?? '';
  const isPhone = useIsPhone();
  const spoolQuery = useSpool(workspaceId, id);
  const workspaceQuery = useWorkspace(workspaceId);
  const deleteSpool = useDeleteSpool(workspaceId);
  /** Set while the edit panel is open; `field` is where it starts. */
  const [editing, setEditing] = useState<{ field?: SpoolField } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const spool = spoolQuery.data;
  const canUpdate = canFilament(workspaceQuery.data, 'update');
  const canDelete = canFilament(workspaceQuery.data, 'delete');

  if (spoolQuery.isPending || workspaceQuery.isPending) {
    return (
      <PageShell centered header={<AppHeader breadcrumb={[INVENTORY]} />}>
        <LoadingSpool message="Loading spool…" />
      </PageShell>
    );
  }

  if (spoolQuery.isLoadingError || workspaceQuery.isLoadingError) {
    return (
      <PageShell centered header={<AppHeader breadcrumb={[INVENTORY]} />}>
        <LoadError
          message="This spool didn't load."
          onRetry={() => retryFailed([spoolQuery, workspaceQuery])}
          action={
            <Button to="/inventory" variant="secondary">
              Back to inventory
            </Button>
          }
        />
      </PageShell>
    );
  }

  if (!spool) {
    return (
      <PageShell centered header={<AppHeader breadcrumb={[INVENTORY]} />}>
        <EmptyState
          picture="notFound"
          title="Spool not found"
          titleAs="h1"
          action={<Button to="/inventory">Back to inventory</Button>}
        >
          It may have been deleted, or the link is wrong.
        </EmptyState>
      </PageShell>
    );
  }

  // Deleting lives in the edit panel, except for someone who can't open it.
  const manage = canUpdate ? (
    <Button variant="secondary" size={isPhone ? 'lg' : 'md'} onClick={() => setEditing({})}>
      Edit
    </Button>
  ) : (
    canDelete && (
      <Button
        variant="secondary"
        size={isPhone ? 'lg' : 'md'}
        onClick={() => setConfirmingDelete(true)}
      >
        Delete spool
      </Button>
    )
  );
  const details = (
    <SpoolDetails spool={spool} onAdd={canUpdate ? (field) => setEditing({ field }) : undefined} />
  );
  const history = <UsageHistory workspaceId={workspaceId} spool={spool} canUpdate={canUpdate} />;

  return (
    <PageShell>
      <AppHeader
        breadcrumb={[INVENTORY, { label: spool.materialName }]}
        actions={!isPhone && manage}
      />

      <div className={styles.page}>
        <SpoolSummary
          workspaceId={workspaceId}
          spool={spool}
          canUpdate={canUpdate}
          action={isPhone && manage}
        />
        <LoadedIn workspaceId={workspaceId} spool={spool} canUpdate={canUpdate} />
        {spool.tag && <TagStrip tag={spool.tag} />}
        {hasBlankDetails(spool) ? (
          <div className={styles.pair}>
            {details}
            {history}
          </div>
        ) : (
          <>
            {details}
            {history}
          </>
        )}
      </div>

      {editing && (
        <EditSpoolPanel
          workspaceId={workspaceId}
          spool={spool}
          focusField={editing.field}
          onDelete={canDelete ? () => setConfirmingDelete(true) : undefined}
          onClose={() => setEditing(null)}
        />
      )}

      {confirmingDelete && (
        <ConfirmDialog
          title="Delete this spool?"
          confirmLabel="Delete"
          pendingLabel="Deleting…"
          pending={deleteSpool.isPending}
          error={deleteSpool.error?.message}
          onConfirm={() =>
            deleteSpool.mutate(spool.id, { onSuccess: () => navigate('/inventory') })
          }
          onCancel={() => setConfirmingDelete(false)}
        >
          <p>This can&apos;t be undone.</p>
        </ConfirmDialog>
      )}
    </PageShell>
  );
}
