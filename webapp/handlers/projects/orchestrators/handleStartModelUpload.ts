import { success } from 'http-response';
import { ModelService, type ModelUpload } from 'model-service';
import { ProjectService } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const modelService = new ModelService();
const projectService = new ProjectService();

/** POST /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model. The browser uploads to S3 itself, with what this returns. */
export const handleStartModelUpload = traceAsync(logger, 'orchestrator', 'handleStartModelUpload', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  fileId: string,
  input: ModelUpload,
): Promise<Response> => {
  const file = await projectService.getFile(workspaceId, projectId, fileId);
  await projectService.requireRoomFor(workspaceId, input.bytes);
  const upload = await modelService.startUpload(workspaceId, file, input);
  return success(200, { upload }, correlationId);
});
