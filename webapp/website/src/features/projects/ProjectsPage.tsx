import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAddProject, useProjects } from '../../api/projects';
import { useSpools } from '../../api/spools';
import { useWorkspace } from '../../api/workspace';
import { AppHeader } from '../../components/AppHeader';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { ErrorMessage } from '../../components/ErrorMessage';
import { PlusIcon } from '../../components/icons';
import { PageShell } from '../../components/PageShell';
import { Text } from '../../components/Text';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { canFilament } from '../../utils/permissions';
import { ProjectNameDialog } from './ProjectNameDialog';
import { ProjectPicture } from './ProjectPicture';
import { isSettled, projectSummary, readNeeds } from './projectText';
import styles from './ProjectsPage.module.css';

/** Every project, and how far along choosing its spools is. */
export function ProjectsPage() {
  const workspaceId = useWorkspaceId() ?? '';
  const navigate = useNavigate();
  const projectsQuery = useProjects(workspaceId);
  const spoolsQuery = useSpools(workspaceId);
  const workspaceQuery = useWorkspace(workspaceId);
  const addProject = useAddProject(workspaceId);
  const [isAdding, setIsAdding] = useState(false);

  const { data: projects } = projectsQuery;
  const { data: spools } = spoolsQuery;
  const { data: workspace } = workspaceQuery;

  if (projectsQuery.isLoadingError || spoolsQuery.isLoadingError || workspaceQuery.isError) {
    return (
      <PageShell centered header={<AppHeader />}>
        <ErrorMessage message="Something went wrong loading your projects." />
      </PageShell>
    );
  }

  if (!projects || !spools || !workspace) {
    return (
      <PageShell>
        <AppHeader />
        <Text variant="h1">Projects</Text>
        <VisuallyHidden role="status">Loading projects…</VisuallyHidden>
        <div className={styles.projects} aria-hidden="true">
          {[1, 2, 3].map((key) => (
            <Card key={key} padding="none" className={styles.placeholder} />
          ))}
        </div>
      </PageShell>
    );
  }

  const canChange = canFilament(workspace, 'update');
  const addButton = canChange && (
    <Button
      variant={projects.length === 0 ? 'primary' : 'secondary'}
      icon={<PlusIcon />}
      onClick={() => {
        addProject.reset();
        setIsAdding(true);
      }}
    >
      New project
    </Button>
  );

  return (
    <PageShell>
      <AppHeader />

      <div className={styles.titleRow}>
        <Text variant="h1">Projects</Text>
        {projects.length > 0 && addButton}
      </div>

      {projects.length === 0 ? (
        <EmptyState title="No projects yet" action={addButton}>
          Add the files you want to print, and see which of your spools match their colors.
        </EmptyState>
      ) : (
        <ul className={styles.projects}>
          {projects.map((project) => {
            const needs = readNeeds(project, spools);
            const isPrinted = needs.every(({ status }) => status === 'printed');
            const isReady = needs.every(({ status }) => isSettled(status));
            return (
              <li key={project.id}>
                <Card
                  as={Link}
                  to={`/projects/${project.id}`}
                  interactive
                  padding="sm"
                  className={styles.project}
                >
                  <ProjectPicture picture={project.picture} filaments={needs} size="lg" />
                  <span className={styles.text}>
                    <Text variant="title" as="span" className={styles.name}>
                      {project.name}
                    </Text>
                    <Text variant="meta">{projectSummary(project, needs)}</Text>
                  </span>
                  {needs.length > 0 && isReady && (
                    <Badge variant="status" tone={isPrinted ? 'neutral' : 'success'}>
                      {isPrinted ? 'Printed' : 'Ready'}
                    </Badge>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {isAdding && (
        <ProjectNameDialog
          title="New project"
          saveLabel="Add project"
          pending={addProject.isPending}
          error={addProject.error?.message}
          onSave={(name) =>
            addProject.mutate(name, { onSuccess: ({ id }) => navigate(`/projects/${id}`) })
          }
          onClose={() => setIsAdding(false)}
        />
      )}
    </PageShell>
  );
}
