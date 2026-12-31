import type { ProjectWithFiles } from 'project-service';

export const chosenSpools = (projects: ProjectWithFiles[]): string[] => projects.flatMap(({ choices }) => choices.flatMap(({ spoolIds }) => spoolIds));

/** The project without spools that were deleted since they were chosen. */
export const withExistingSpools = (project: ProjectWithFiles, existing: Set<string>): ProjectWithFiles => ({
  ...project,
  choices: project.choices
    .map((choice) => ({ ...choice, spoolIds: choice.spoolIds.filter((id) => existing.has(id)) }))
    .filter(({ spoolIds }) => spoolIds.length > 0),
});
