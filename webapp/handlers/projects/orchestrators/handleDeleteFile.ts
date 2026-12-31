import { noContent } from 'http-response';
import { ModelService } from 'model-service';
import { ProjectService } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const modelService = new ModelService();
const projectService = new ProjectService();

/** DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId} */
export const handleDeleteFile = traceAsync(logger, 'orchestrator', 'handleDeleteFile', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  fileId: string,
): Promise<Response> => {
  const file = await projectService.deleteFile(workspaceId, projectId, fileId);
  await modelService.remove(workspaceId, [file]);
  await announce(workspaceId, projectId);
  return noContent(correlationId);
});
