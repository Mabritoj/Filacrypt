import { useModelUploads } from '../../../api/models';
import type { ProjectFile } from '../../../api/types';

export interface ShownModels {
  /** The files of a project that can be shown in 3D: stored, or added on this device just now. */
  models: ProjectFile[];
  /** The one in the 3D view: the one that was picked, or the last that was added here, or the first. */
  openModel?: ProjectFile;
}

export function useShownModels(
  workspaceId: string,
  files: ProjectFile[],
  pickedId?: string,
): ShownModels {
  const uploads = useModelUploads(workspaceId);
  const models = files.filter(({ id, modelBytes }) => modelBytes || uploads.has(id));
  const openModel =
    models.find(({ id }) => id === pickedId) ??
    // One that was just added is what the person wants to see.
    models.filter(({ id }) => uploads.has(id)).at(-1) ??
    models[0];
  return { models, openModel };
}
