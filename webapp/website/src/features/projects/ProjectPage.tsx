import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  useChangeFilament,
  useChangeFiles,
  useDeleteFile,
  useDeleteProject,
  useProject,
  useRenameProject,
} from '../../api/projects';
import { usePrinters } from '../../api/printers';
import { useSpools } from '../../api/spools';
import { usePreferences } from '../../api/user';
import { useWorkspace } from '../../api/workspace';
import type { Printer, Project, ProjectFile, Spool, Workspace } from '../../api/types';
import { Alert } from '../../components/Alert';
import { AppHeader } from '../../components/AppHeader';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { ErrorMessage } from '../../components/ErrorMessage';
import { FileButton } from '../../components/FileButton';
import { IconButton } from '../../components/IconButton';
import { ChevronLeftIcon, MoreIcon, PlusIcon } from '../../components/icons';
import { LoadingSpool } from '../../components/LoadingSpool';
import { Menu, MenuGroup, MenuItem } from '../../components/Menu';
import { PageShell } from '../../components/PageShell';
import { Text } from '../../components/Text';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { cx } from '../../utils/cx';
import { canFilament } from '../../utils/permissions';
import { AddFilesDialog } from './AddFilesDialog';
import type { AllocatedNeed } from './allocate';
import { CopiesDialog } from './CopiesDialog';
import { CorrectFilamentDialog } from './CorrectFilamentDialog';
import { FileRow } from './FileRow';
import { NeedRow } from './NeedRow';
import { ModelSection } from './model/ModelSection';
import { useShownModels } from './model/useShownModels';
import { identityOf, type PrintUnit } from './needs';
import { ProjectNameDialog } from './ProjectNameDialog';
import { projectSummary, readNeeds } from './projectText';
import { PRINT_FILES } from './reading/readPrintFile';
import { SetColorsDialog } from './SetColorsDialog';
import { SpoolsPanel } from './SpoolsPanel';
import { suggestSpools } from './suggest';
import { useAddFiles } from './useAddFiles';
import styles from './ProjectPage.module.css';

/** One project: the filament it needs, the spools for it, and its files. */
export function ProjectPage() {
  const { id = '' } = useParams();
  const workspaceId = useWorkspaceId() ?? '';
  const projectQuery = useProject(workspaceId, id);
  const spoolsQuery = useSpools(workspaceId);
  const printersQuery = usePrinters(workspaceId);
  const workspaceQuery = useWorkspace(workspaceId);

  const { data: project } = projectQuery;
  const { data: spools } = spoolsQuery;
  const { data: printers } = printersQuery;
  const { data: workspace } = workspaceQuery;

  if (
    [projectQuery, spoolsQuery, printersQuery, workspaceQuery].some((query) => query.isLoadingError)
  ) {
    return (
      <PageShell centered header={<AppHeader />}>
        <ErrorMessage message="Something went wrong loading this project." />
        <Button to="/projects" variant="secondary">
          Back to projects
        </Button>
      </PageShell>
    );
  }

  if (project === null) {
    return (
      <PageShell centered header={<AppHeader />}>
        <EmptyState
          title="Project not found."
          titleAs="h1"
          action={
            <Button to="/projects" variant="secondary">
              Back to projects
            </Button>
          }
        >
          It may have been deleted, or the link is wrong.
        </EmptyState>
      </PageShell>
    );
  }

  if (!project || !spools || !printers || !workspace) {
    return (
      <PageShell centered header={<AppHeader />}>
        <LoadingSpool message="Loading project…" />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <AppHeader />
      <ProjectDetails
        key={project.id}
        workspaceId={workspaceId}
        project={project}
        spools={spools}
        printers={printers}
        workspace={workspace}
      />
    </PageShell>
  );
}

/** What is open on top of the page. Filaments go by key and files by ID, so what's shown follows a refetch. */
type Open =
  | { kind: 'rename' }
  | { kind: 'delete' }
  | { kind: 'colors' }
  | { kind: 'spools'; key: string }
  | { kind: 'correct'; key: string }
  | { kind: 'copies'; fileId: string }
  | { kind: 'remove'; fileId: string };

interface ProjectDetailsProps {
  workspaceId: string;
  project: Project;
  spools: Spool[];
  printers: Printer[];
  workspace: Workspace;
}

function ProjectDetails({
  workspaceId,
  project,
  spools,
  printers,
  workspace,
}: ProjectDetailsProps) {
  const navigate = useNavigate();
  const { weightUnit } = usePreferences();
  const adding = useAddFiles(workspaceId, project);
  const renameProject = useRenameProject(workspaceId, project.id);
  const deleteProject = useDeleteProject(workspaceId);
  const changeFiles = useChangeFiles(workspaceId, project.id);
  const deleteFile = useDeleteFile(workspaceId, project.id);
  const changeFilament = useChangeFilament(workspaceId, project.id);
  const [open, setOpenState] = useState<Open | null>(null);

  const { files } = project;
  const models = useShownModels(workspaceId, files);
  const needs = readNeeds(project, spools);
  // Choosing a spool for one says what it should look like, too.
  const unset = needs.filter(({ isStarterColor, status }) => isStarterColor && status === 'open');
  const canChange = canFilament(workspace, 'update');
  const isSaving = changeFiles.isPending || changeFilament.isPending || adding.isSaving;
  const close = () => setOpenState(null);
  /** Starts clean: what went wrong the last time is over. */
  const setOpen = (next: Open) => {
    for (const mutation of [
      renameProject,
      deleteProject,
      changeFiles,
      deleteFile,
      changeFilament,
    ]) {
      mutation.reset();
    }
    setOpenState(next);
  };

  const openNeed = open && 'key' in open ? needs.find(({ key }) => key === open.key) : undefined;
  const openFile =
    open && 'fileId' in open ? files.find(({ id }) => id === open.fileId) : undefined;
  // One in a dialog is shown there.
  const pageError = open ? undefined : (changeFiles.error ?? changeFilament.error)?.message;

  function setPrinted(file: ProjectFile, { bed }: PrintUnit, printed: number) {
    const { id, beds } = file;
    changeFiles.mutate({
      change: [
        bed === undefined
          ? { id, printed }
          : { id, beds: beds.map((other, i) => (i === bed ? { ...other, printed } : other)) },
      ],
    });
  }

  function removeSpool(need: AllocatedNeed, spoolId: string) {
    const spoolIds = need.uses.map(({ spool }) => spool.id).filter((id) => id !== spoolId);
    changeFilament.mutate([{ ...identityOf(need), spoolIds }]);
  }

  const addButton = canChange && (
    <FileButton
      icon={<PlusIcon />}
      accept={PRINT_FILES}
      multiple
      onFiles={(chosen) => void adding.start(chosen)}
      loading={adding.isBusy}
    >
      {adding.isBusy ? 'Reading…' : 'Add files'}
    </FileButton>
  );

  return (
    <>
      <Button
        to="/projects"
        variant="ghost"
        size="sm"
        icon={<ChevronLeftIcon size={14} />}
        className={styles.back}
      >
        Projects
      </Button>
      <div className={styles.titleRow}>
        <div className={styles.title}>
          <Text variant="h1">{project.name}</Text>
          <Text variant="bodySm" tone="muted" className={styles.summary}>
            {projectSummary(project, needs)}
          </Text>
        </div>
        {canChange && (
          <div className={styles.actions}>
            {files.length > 0 && addButton}
            <Menu
              label="Project options"
              trigger={(triggerProps) => (
                <IconButton
                  {...triggerProps}
                  label="Project options"
                  variant="outline"
                  icon={<MoreIcon size={18} />}
                />
              )}
            >
              <MenuGroup>
                <MenuItem onClick={() => setOpen({ kind: 'rename' })}>Rename project</MenuItem>
              </MenuGroup>
              <MenuGroup>
                <MenuItem tone="destructive" onClick={() => setOpen({ kind: 'delete' })}>
                  Delete project
                </MenuItem>
              </MenuGroup>
            </Menu>
          </div>
        )}
      </div>

      {pageError && (
        <Alert tone="error" className={styles.error}>
          {pageError}
        </Alert>
      )}

      {files.length === 0 ? (
        <EmptyState title="Add your print files" action={addButton}>
          A 3MF from PrusaSlicer shows its colors, and a sliced file also how much filament it
          takes. They are read on this device. Only a 3MF is also stored, for the 3D view.
        </EmptyState>
      ) : (
        <div className={cx(styles.content, models.length > 0 && styles.withModel)}>
          {models.length > 0 && (
            <ModelSection
              workspaceId={workspaceId}
              files={models}
              needs={needs}
              className={styles.model}
            />
          )}
          <div className={styles.lists}>
            <Text variant="h2" className={styles.heading}>
              Filament
            </Text>
            {canChange && unset.length > 0 && (
              <div className={styles.unset}>
                <Alert tone="warning" className={styles.unsetText}>
                  {unset.length === 1
                    ? '1 filament still has the color PrusaSlicer starts with. Set the color you’ll print to see which spools match.'
                    : `${unset.length} filaments still have the colors PrusaSlicer starts with. Set the colors you’ll print to see which spools match.`}
                </Alert>
                <Button onClick={() => setOpen({ kind: 'colors' })} disabled={isSaving}>
                  Set {unset.length === 1 ? 'color' : 'colors'}
                </Button>
              </div>
            )}
            <div className={styles.rows}>
              {needs.map((need) => (
                <NeedRow
                  key={need.key}
                  need={need}
                  printers={printers}
                  closeCount={suggestSpools(need, needs, spools).close.length}
                  weightUnit={weightUnit}
                  isSaving={isSaving}
                  {...(canChange && {
                    onChoose: () => setOpen({ kind: 'spools', key: need.key }),
                    onRemoveSpool: (spoolId: string) => removeSpool(need, spoolId),
                    onCorrect: () => setOpen({ kind: 'correct', key: need.key }),
                  })}
                />
              ))}
            </div>

            <Text variant="h2" className={styles.heading}>
              Files
            </Text>
            <ul className={styles.rows}>
              {files.map((file) => (
                <FileRow
                  key={file.id}
                  file={file}
                  weightUnit={weightUnit}
                  isSaving={isSaving}
                  actions={
                    canChange
                      ? {
                          onPrinted: (unit, printed) => setPrinted(file, unit, printed),
                          onAddSliced: (chosen) => void adding.start(chosen, file),
                          onRemoveSliced: (bed) =>
                            changeFiles.mutate({
                              change: [
                                { id: file.id, beds: file.beds.filter((_bed, i) => i !== bed) },
                              ],
                            }),
                          onSetCopies: () => setOpen({ kind: 'copies', fileId: file.id }),
                          onRemove: () => setOpen({ kind: 'remove', fileId: file.id }),
                        }
                      : undefined
                  }
                />
              ))}
            </ul>
          </div>
        </div>
      )}

      <AddFilesDialog adding={adding} />
      {open?.kind === 'rename' && (
        <ProjectNameDialog
          title="Rename project"
          saveLabel="Save"
          name={project.name}
          pending={renameProject.isPending}
          error={renameProject.error?.message}
          onSave={(name) => renameProject.mutate(name, { onSuccess: close })}
          onClose={close}
        />
      )}
      {open?.kind === 'delete' && (
        <ConfirmDialog
          title={`Delete ${project.name}?`}
          confirmLabel="Delete project"
          pendingLabel="Deleting…"
          pending={deleteProject.isPending}
          error={deleteProject.error?.message}
          onConfirm={() =>
            deleteProject.mutate(project.id, { onSuccess: () => navigate('/projects') })
          }
          onCancel={close}
        >
          <p>Its files go with it. Your spools stay as they are.</p>
        </ConfirmDialog>
      )}
      {open?.kind === 'spools' && openNeed && (
        <SpoolsPanel
          workspaceId={workspaceId}
          projectId={project.id}
          need={openNeed}
          needs={needs}
          spools={spools}
          printers={printers}
          weightUnit={weightUnit}
          canAddSpool={canFilament(workspace, 'create')}
          onClose={close}
        />
      )}
      {open?.kind === 'correct' && openNeed && (
        <CorrectFilamentDialog
          workspaceId={workspaceId}
          projectId={project.id}
          need={openNeed}
          needs={needs}
          onClose={close}
        />
      )}
      {open?.kind === 'colors' && unset.length > 0 && (
        <SetColorsDialog
          needs={unset}
          pending={changeFilament.isPending}
          error={changeFilament.error?.message}
          onSave={(changes) => changeFilament.mutate(changes, { onSuccess: close })}
          onClose={close}
        />
      )}
      {open?.kind === 'copies' && openFile && (
        <CopiesDialog
          file={openFile}
          pending={changeFiles.isPending}
          error={changeFiles.error?.message}
          onSave={(copies) =>
            changeFiles.mutate({ change: [{ id: openFile.id, copies }] }, { onSuccess: close })
          }
          onClose={close}
        />
      )}
      {open?.kind === 'remove' && openFile && (
        <ConfirmDialog
          title={`Remove ${openFile.name}?`}
          confirmLabel="Remove file"
          pendingLabel="Removing…"
          pending={deleteFile.isPending}
          error={deleteFile.error?.message}
          onConfirm={() => deleteFile.mutate(openFile.id, { onSuccess: close })}
          onCancel={close}
        >
          <p>Spools that were chosen only for this file are taken off the project too.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
