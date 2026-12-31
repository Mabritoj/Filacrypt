import { success } from 'http-response';
import { ModelService } from 'model-service';
import { ProjectService } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const modelService = new ModelService();
const projectService = new ProjectService();

/** GET /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model: a link that works for a few minutes. */
export const handleGetModelLink = traceAsync(logger, 'orchestrator', 'handleGetModelLink', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  fileId: string,
): Promise<Response> => {
  const file = await projectService.getFile(workspaceId, projectId, fileId);
  return success(200, { url: await modelService.linkTo(workspaceId, file) }, correlationId);
});
