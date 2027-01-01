import { useId, useRef, useState } from 'react';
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
import { MoreIcon, PlusIcon } from '../../components/icons';
import { LoadingSpool } from '../../components/LoadingSpool';
import { Menu, MenuGroup, MenuItem } from '../../components/Menu';
import { PageShell } from '../../components/PageShell';
import { TabPanel, Tabs } from '../../components/Tabs';
import { Text } from '../../components/Text';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { canFilament } from '../../utils/permissions';
import { AddFilesDialog } from './AddFilesDialog';
import type { AllocatedNeed } from './allocate';
import { BedList } from './BedList';
import { CopiesDialog } from './CopiesDialog';
import { CorrectFilamentDialog } from './CorrectFilamentDialog';
import { FileRow } from './FileRow';
import { FilesPane, type FilesTab } from './FilesPane';
import { NeedRow } from './NeedRow';
import type { PartPictures } from './model/ModelSection';
import { useShownModels } from './model/useShownModels';
import { identityOf, type PrintUnit } from './needs';
import { ProjectNameDialog } from './ProjectNameDialog';
import { projectSummary, readNeeds } from './projectText';
import { PRINT_FILES } from './reading/readPrintFile';
import { SlicedHint } from './SlicedHint';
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
  const header = (name?: string) => (
    <AppHeader
      breadcrumb={[{ label: 'Projects', to: '/projects' }, ...(name ? [{ label: name }] : [])]}
    />
  );

  if (
    [projectQuery, spoolsQuery, printersQuery, workspaceQuery].some((query) => query.isLoadingError)
  ) {
    return (
      <PageShell centered header={header()}>
        <ErrorMessage message="Something went wrong loading this project." />
        <Button to="/projects" variant="secondary">
          Back to projects
        </Button>
      </PageShell>
    );
  }

  if (project === null) {
    return (
      <PageShell centered header={header()}>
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
      <PageShell centered header={header()}>
        <LoadingSpool message="Loading project…" />
      </PageShell>
    );
  }

  return (
    <PageShell header={header(project.name)}>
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
  const paneRef = useRef<HTMLDivElement>(null);
  const listsId = useId();
  const [tab, setTab] = useState<FilesTab>('view');
  const [list, setList] = useState('filament');
  const adding = useAddFiles(workspaceId, project, (added) => {
    if (added.some(({ kind }) => kind === 'model')) setTab('view');
  });
  const [partPictures, setPartPictures] = useState<PartPictures>(new Map());
  /** The filament whose parts the model shows. */
  const [highlightedKey, setHighlightedKey] = useState<string>();
  const renameProject = useRenameProject(workspaceId, project.id);
  const deleteProject = useDeleteProject(workspaceId);
  const changeFiles = useChangeFiles(workspaceId, project.id);
  const deleteFile = useDeleteFile(workspaceId, project.id);
  const changeFilament = useChangeFilament(workspaceId, project.id);
  const [open, setOpenState] = useState<Open | null>(null);

  const { files } = project;
  const models = useShownModels(workspaceId, files);
  const needs = readNeeds(project, spools);
  const highlighted = needs.find(({ key }) => key === highlightedKey);
  const canChange = canFilament(workspace, 'update');
  const hasBeds = files.reduce((sum, { bedCount }) => sum + bedCount, 0) > 1;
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

  function toggleHighlight(key: string) {
    setHighlightedKey(key === highlightedKey ? undefined : key);
    showPane('view');
  }

  function showPane(next: FilesTab) {
    setTab(next);
    // On a phone it's further up.
    paneRef.current?.scrollIntoView({ block: 'nearest' });
  }

  function removeSpool(need: AllocatedNeed, spoolId: string) {
    const spoolIds = need.uses.map(({ spool }) => spool.id).filter((id) => id !== spoolId);
    changeFilament.mutate([{ ...identityOf(need), spoolIds }]);
  }

  const filamentRows = (
    <div className={styles.rows}>
      {canChange && (
        <SlicedHint
          files={files}
          hasGrams={needs.some(({ grams }) => grams > 0)}
          onAddSliced={(chosen, model) => void adding.start(chosen, model)}
          onShowFiles={() => showPane('files')}
          isSaving={isSaving || adding.isBusy}
        />
      )}
      {needs.map((need) => (
        <NeedRow
          key={need.key}
          need={need}
          printers={printers}
          closeCount={suggestSpools(need, needs, spools).close.length}
          weightUnit={weightUnit}
          isSaving={isSaving}
          picture={partPictures.get(need.key)}
          isDrawing={partPictures.has(need.key) && !partPictures.get(need.key)}
          isHighlighted={need.key === highlightedKey}
          onHighlight={() => toggleHighlight(need.key)}
          {...(canChange && {
            onChoose: () => setOpen({ kind: 'spools', key: need.key }),
            onRemoveSpool: (spoolId: string) => removeSpool(need, spoolId),
            onCorrect: () => setOpen({ kind: 'correct', key: need.key }),
          })}
        />
      ))}
    </div>
  );

  const addButton = canChange && (
    <FileButton
      variant={files.length === 0 ? 'primary' : 'secondary'}
      size={files.length === 0 ? 'md' : 'sm'}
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
      <div className={styles.titleRow}>
        <Text variant="h1" className={styles.title}>
          {project.name}
        </Text>
        {canChange && (
          <Menu
            label="Project options"
            trigger={(triggerProps) => (
              <IconButton {...triggerProps} label="Project options" icon={<MoreIcon size={18} />} />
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
        )}
      </div>
      <Text variant="bodySm" tone="muted" className={styles.summary}>
        {projectSummary(project, needs)}
      </Text>

      {pageError && (
        <Alert tone="error" className={styles.error}>
          {pageError}
        </Alert>
      )}

      {files.length === 0 ? (
        <EmptyState title="Add your print files" action={addButton}>
          A 3MF from PrusaSlicer, Bambu Studio or OrcaSlicer shows its colors, and a sliced file
          also how much filament it takes. They are read on this device. Only a 3MF is also stored,
          for the 3D view.
        </EmptyState>
      ) : (
        <div className={styles.content}>
          <div ref={paneRef} className={styles.side}>
            <FilesPane
              workspaceId={workspaceId}
              fileCount={files.length}
              models={models}
              needs={needs}
              tab={tab}
              onTabChange={setTab}
              addButton={addButton}
              highlighted={highlighted}
              onShowAll={() => setHighlightedKey(undefined)}
              onPartPictures={setPartPictures}
            >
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
            </FilesPane>
          </div>
          <div className={styles.lists}>
            {hasBeds ? (
              <div className={styles.pane}>
                <Tabs
                  id={listsId}
                  aria-label="What it needs"
                  tabs={[
                    { id: 'filament', label: 'Filament' },
                    { id: 'beds', label: 'By bed' },
                  ]}
                  activeId={list}
                  onChange={setList}
                />
                <TabPanel tabsId={listsId} tabId={list}>
                  {list === 'beds' ? (
                    <BedList
                      workspaceId={workspaceId}
                      files={files}
                      needs={needs}
                      printers={printers}
                      weightUnit={weightUnit}
                      isSaving={isSaving || adding.isBusy}
                      {...(canChange && {
                        onChoose: (key) => setOpen({ kind: 'spools', key }),
                        onAddSliced: (chosen, model, bed) => void adding.start(chosen, model, bed),
                      })}
                    />
                  ) : (
                    filamentRows
                  )}
                </TabPanel>
              </div>
            ) : (
              <>
                <div className={styles.heading}>
                  <Text variant="h2">Filament</Text>
                </div>
                {filamentRows}
              </>
            )}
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
