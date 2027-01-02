import { Link } from 'react-router-dom';
import type { Project, Spool } from '../../api/types';
import { Badge } from '../../components/Badge';
import { Card } from '../../components/Card';
import { Text } from '../../components/Text';
import { cx } from '../../utils/cx';
import { ProjectPicture } from './ProjectPicture';
import { isSettled, projectSummary, readNeeds } from './projectText';
import styles from './ProjectCard.module.css';

export interface ProjectCardProps {
  project: Project;
  /** All of the workspace's, for what the chosen ones have left. */
  spools: Spool[];
  /** `sm` has its picture beside the name, for a narrow list. */
  size?: 'sm' | 'lg';
}

/** A project, and how far along choosing its spools is. Opens its page. */
export function ProjectCard({ project, spools, size = 'lg' }: ProjectCardProps) {
  const needs = readNeeds(project, spools);
  const isPrinted = needs.every(({ status }) => status === 'printed');
  const isReady = needs.every(({ status }) => isSettled(status));

  return (
    <Card
      as={Link}
      to={`/projects/${project.id}`}
      interactive
      padding="sm"
      className={cx(styles.project, styles[size])}
    >
      <ProjectPicture picture={project.picture} filaments={needs} size={size} />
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
  );
}
