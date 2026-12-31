import { success } from 'http-response';
import { ModelService } from 'model-service';
import { ProjectService } from 'project-service';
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
  try {
    const file = await projectService.setModel(workspaceId, projectId, fileId, modelBytes);
    await announce(workspaceId, projectId);
    return success(200, { file }, correlationId);
  } catch (err) {
    // The file was just removed, or there's no room: nothing would ever show or delete it.
    await modelService.remove(workspaceId, [{ ...before, modelBytes }]);
    throw err;
  }
});
