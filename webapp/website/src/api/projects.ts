import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFind, apiRequest } from './client';
import { queryKeys, refetchOnReturn } from './queryKeys';
import type { MaterialType, Project, ProjectFile } from './types';

const path = (workspaceId: string, projectId?: string) =>
  `/workspaces/${workspaceId}/projects${projectId ? `/${projectId}` : ''}`;

/** The workspace's projects, changed last first. Their files come without a picture. */
export function useProjects(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.projects(workspaceId),
    queryFn: async () => {
      const { projects } = await apiRequest<{ projects: Project[] }>(
        path(workspaceId),
        'fetch projects',
      );
      return projects;
    },
    ...refetchOnReturn,
    enabled: !!workspaceId,
  });
}

/** One project, or `null` when there's no such project. */
export function useProject(workspaceId: string, projectId: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.project(workspaceId, projectId),
    queryFn: async () => {
      const found = await apiFind<{ project: Project }>(
        path(workspaceId, projectId),
        'fetch project',
      );
      return found && found.project;
    },
    // Coming from the list, show the copy it already has while the pictures load.
    placeholderData: () =>
      queryClient
        .getQueryData<Project[]>(queryKeys.projects(workspaceId))
        ?.find(({ id }) => id === projectId),
    ...refetchOnReturn,
    enabled: !!workspaceId && !!projectId,
  });
}

/**
 * A change to a project. It's finished once the page has the result, also after
 * a failure: someone else may have changed it first.
 */
function useProjectChange<Input, Result = void>(
  workspaceId: string,
  change: (input: Input) => Promise<Result>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) }),
  });
}

export function useAddProject(workspaceId: string) {
  return useProjectChange(workspaceId, async (name: string) => {
    const { project } = await apiRequest<{ project: Project }>(path(workspaceId), 'add project', {
      method: 'POST',
      body: { name },
    });
    return project;
  });
}

export function useRenameProject(workspaceId: string, projectId: string) {
  return useProjectChange(workspaceId, (name: string) =>
    apiRequest(path(workspaceId, projectId), 'rename project', { method: 'PATCH', body: { name } }),
  );
}

export function useDeleteProject(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) =>
      apiRequest(path(workspaceId, projectId), 'delete project', { method: 'DELETE' }),
    onSuccess: async (_data, projectId) => {
      queryClient.setQueryData(queryKeys.project(workspaceId, projectId), null);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.projects(workspaceId),
        exact: true,
      });
    },
  });
}

/** What was read from a file, and the files it takes the place of. */
export type NewProjectFile = Omit<
  ProjectFile,
  'id' | 'projectId' | 'modelBytes' | 'addedAt' | 'addedBy'
> & {
  replaces: string[];
};
export type ProjectFileChange = { id: string } & Partial<
  Pick<ProjectFile, 'copies' | 'bedCopies' | 'printed' | 'beds'>
>;

/**
 * Adds files and changes others, one after the other: each change builds on the
 * one before it. Gives the files it added, in the same order.
 */
export function useChangeFiles(workspaceId: string, projectId: string) {
  const files = `${path(workspaceId, projectId)}/files`;
  return useProjectChange(
    workspaceId,
    async ({ add = [], change = [] }: { add?: NewProjectFile[]; change?: ProjectFileChange[] }) => {
      const added: ProjectFile[] = [];
      for (const body of add) {
        const { file } = await apiRequest<{ file: ProjectFile }>(files, 'add file', {
          method: 'POST',
          body,
        });
        added.push(file);
      }
      for (const { id, ...body } of change) {
        await apiRequest(`${files}/${id}`, 'update file', { method: 'PATCH', body });
      }
      return added;
    },
  );
}

/**
 * Saves which beds each filament of a file is on, in the order of its
 * filaments. Not a change someone made, so it's no reason to hold up the page.
 */
export function useSaveBeds(workspaceId: string) {
  const queryClient = useQueryClient();
  return async ({ projectId, id }: ProjectFile, filamentBeds: number[][]) => {
    await apiRequest(`${path(workspaceId, projectId)}/files/${id}`, 'update file', {
      method: 'PATCH',
      body: { filamentBeds },
    });
    await queryClient.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) });
  };
}

export function useDeleteFile(workspaceId: string, projectId: string) {
  return useProjectChange(workspaceId, (fileId: string) =>
    apiRequest(`${path(workspaceId, projectId)}/files/${fileId}`, 'remove file', {
      method: 'DELETE',
    }),
  );
}

/** A filament as a project tells them apart. `null` is for one the file doesn't say. */
export interface FilamentIdentity {
  colorHex: string | null;
  materialType: MaterialType | null;
  /** Only sent when it's so. A correction never has it. */
  isStarterColor?: true;
}

export type FilamentChange = FilamentIdentity &
  ({ spoolIds: string[] } | { correction: FilamentIdentity; spoolIds?: never });

/** Sets a filament's spools, or corrects what it is in every file of the project. Several go one after the other. */
export function useChangeFilament(workspaceId: string, projectId: string) {
  return useProjectChange(workspaceId, async (changes: FilamentChange[]) => {
    for (const body of changes) {
      await apiRequest(`${path(workspaceId, projectId)}/filament`, 'change filament', {
        method: 'PUT',
        body,
      });
    }
  });
}
