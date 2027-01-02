import { useProjects } from '../../api/projects';
import { useSpools } from '../../api/spools';
import { ErrorMessage } from '../../components/ErrorMessage';
import { LoadingSpool } from '../../components/LoadingSpool';
import { retryFailed } from '../../utils/retryFailed';
import { ProjectCard } from '../projects/ProjectCard';
import { CardList } from './CardList';

export interface ProjectCardsProps {
  workspaceId: string;
  projectIds: string[];
  onShowAll: () => void;
}

/** The projects an answer is about. Only read once there is such an answer: most pages don't have them yet. */
export function ProjectCards({ workspaceId, projectIds, onShowAll }: ProjectCardsProps) {
  const projectsQuery = useProjects(workspaceId);
  const spoolsQuery = useSpools(workspaceId);
  const { data: projects } = projectsQuery;
  const { data: spools } = spoolsQuery;

  if (projectsQuery.isLoadingError || spoolsQuery.isLoadingError) {
    return (
      <ErrorMessage
        message="The projects didn't load."
        onRetry={() => retryFailed([projectsQuery, spoolsQuery])}
      />
    );
  }
  if (!projects || !spools) return <LoadingSpool size="sm" message="Loading projects…" />;

  return (
    <CardList onShowAll={onShowAll}>
      {projectIds.flatMap((id) => {
        const project = projects.find((one) => one.id === id);
        return project
          ? [<ProjectCard key={id} project={project} spools={spools} size="sm" />]
          : [];
      })}
    </CardList>
  );
}
