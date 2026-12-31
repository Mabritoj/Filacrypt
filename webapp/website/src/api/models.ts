import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { LIMITS } from '../utils/limits';
import { apiRequest } from './client';
import { keepModel, keptModel } from './keptModels';
import { queryKeys } from './queryKeys';
import type { ProjectFile } from './types';

const path = (workspaceId: string, { projectId, id }: Pick<ProjectFile, 'projectId' | 'id'>) =>
  `/workspaces/${workspaceId}/projects/${projectId}/files/${id}/model`;

/** The 3MF of a file in a project. */
interface Model {
  file: Pick<ProjectFile, 'projectId' | 'id'>;
  content: Blob;
}

/** A file larger than this is only shown while the page is open. */
export const canBeStored = (content: Blob) => content.size <= LIMITS.modelBytes;

/** Straight to and from the storage. It isn't our API, so it gets no sign-in: the link has all it needs. */
async function transfer(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`The storage answered ${response.status}.`);
  return response;
}

/**
 * Stores the model of a file, so it can be opened in 3D later and on other
 * devices. It goes on when the person moves to another page of the app.
 */
export function useStoreModel(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: queryKeys.modelUploads(workspaceId),
    mutationFn: async ({ file, content }: Model) => {
      if (!canBeStored(content)) throw new Error('A model can be at most 200 MB.');
      const { upload } = await apiRequest<{
        upload: { url: string; fields: Record<string, string> };
      }>(path(workspaceId, file), 'store model', {
        method: 'POST',
        body: { bytes: content.size },
      });
      const form = new FormData();
      for (const [name, value] of Object.entries(upload.fields)) form.append(name, value);
      // S3 ignores what comes after the file.
      form.append('file', content);
      await transfer(upload.url, { method: 'POST', body: form });
      await apiRequest(path(workspaceId, file), 'store model', { method: 'PUT' });
    },
    onSuccess: (_data, { file, content }) => {
      void keepModel(file.id, content);
      return queryClient.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) });
    },
    // Kept while the app is open: it holds the only copy when it couldn't be stored.
    gcTime: Infinity,
  });
}

export interface ModelUpload extends Model {
  status: 'pending' | 'error' | 'success' | 'idle';
  error?: string;
}

/** The models added on this device, by file, with the last try of each. */
export function useModelUploads(workspaceId: string): ReadonlyMap<string, ModelUpload> {
  const uploads = useMutationState({
    filters: { mutationKey: queryKeys.modelUploads(workspaceId) },
    select: ({ state }): ModelUpload => ({
      ...(state.variables as Model),
      status: state.status,
      error: (state.error as Error | null)?.message,
    }),
  });
  return new Map(uploads.map((upload) => [upload.file.id, upload]));
}

/** Gets a stored model: from this device if it was opened here before. */
export async function fetchModel(
  workspaceId: string,
  file: Pick<ProjectFile, 'projectId' | 'id'>,
  signal?: AbortSignal,
): Promise<Blob> {
  const kept = await keptModel(file.id);
  if (kept) return kept;
  const { url } = await apiRequest<{ url: string }>(path(workspaceId, file), 'load model');
  const content = await (await transfer(url, { signal })).blob();
  void keepModel(file.id, content);
  return content;
}
