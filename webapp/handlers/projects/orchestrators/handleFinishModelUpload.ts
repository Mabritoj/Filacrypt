import { success } from 'http-response';
import { ModelService } from 'model-service';
import { ProjectService, type ProjectFile } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const modelService = new ModelService();
const projectService = new ProjectService();

/** PUT /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model, once the upload is done. */
export const handleFinishModelUpload = traceAsync(logger, 'orchestrator', 'handleFinishModelUpload', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  fileId: string,
): Promise<Response> => {
  const before = await projectService.getFile(workspaceId, projectId, fileId);
  // Asked again, after an answer that got lost.
  if (before.modelBytes) return success(200, { file: before }, correlationId);

  const modelBytes = await modelService.finishUpload(workspaceId, before);
  let file: ProjectFile | null;
  try {
    file = await projectService.setModel(workspaceId, projectId, fileId, modelBytes);
  } catch (err) {
    // It may be saved after all: by the same request sent twice, or when only the answer got lost.
    file = await projectService.findFile(workspaceId, projectId, fileId);
    if (!file?.modelBytes) {
      // The file was just removed, or there's no room: nothing would ever show or delete it.
      await modelService.remove(workspaceId, [{ ...before, modelBytes }]);
      throw err;
    }
  }
  await announce(workspaceId, projectId);
  return success(200, { file }, correlationId);
});
