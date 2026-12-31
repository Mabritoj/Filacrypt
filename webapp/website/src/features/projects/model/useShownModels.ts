import { useModelUploads } from '../../../api/models';
import type { ProjectFile } from '../../../api/types';

/** The files of a project that can be shown in 3D: stored, or added on this device just now. */
export function useShownModels(workspaceId: string, files: ProjectFile[]): ProjectFile[] {
  const uploads = useModelUploads(workspaceId);
  return files.filter(({ id, modelBytes }) => modelBytes || uploads.has(id));
}
