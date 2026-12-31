import { noContent } from 'http-response';
import { ModelService } from 'model-service';
import { ProjectService } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const modelService = new ModelService();
const projectService = new ProjectService();

/** DELETE /workspaces/{workspaceId}/projects/{projectId}. Its spools stay as they are. */
export const handleDeleteProject = traceAsync(logger, 'orchestrator', 'handleDeleteProject', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
): Promise<Response> => {
  const files = await projectService.deleteProject(workspaceId, projectId);
  await modelService.remove(workspaceId, files);
  await announce(workspaceId, projectId);
  return noContent(correlationId);
});
