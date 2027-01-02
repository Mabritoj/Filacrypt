import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAddProject, useProjects } from '../../api/projects';
import { useSpools } from '../../api/spools';
import { useWorkspace } from '../../api/workspace';
import { AppHeader } from '../../components/AppHeader';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { PlusIcon } from '../../components/icons';
import { LoadError } from '../../components/LoadError';
import { LoadingSpool } from '../../components/LoadingSpool';
import { PageShell } from '../../components/PageShell';
import { Text } from '../../components/Text';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { canFilament } from '../../utils/permissions';
import { retryFailed } from '../../utils/retryFailed';
import { ProjectCard } from './ProjectCard';
import { ProjectNameDialog } from './ProjectNameDialog';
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

  if (projectsQuery.isLoadingError || spoolsQuery.isLoadingError || workspaceQuery.isLoadingError) {
    return (
      <PageShell centered header={<AppHeader />}>
        <LoadError
          message="Your projects didn't load."
          onRetry={() => retryFailed([projectsQuery, spoolsQuery, workspaceQuery])}
        />
      </PageShell>
    );
  }

  if (!projects || !spools || !workspace) {
    return (
      <PageShell centered header={<AppHeader />}>
        <LoadingSpool message="Loading projects…" />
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
        <EmptyState picture="projects" title="No projects yet" action={addButton}>
          Add the files you want to print, and see which of your spools match their colors.
        </EmptyState>
      ) : (
        <ul className={styles.projects}>
          {projects.map((project) => (
            <li key={project.id}>
              <ProjectCard project={project} spools={spools} />
            </li>
          ))}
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
