import { noContent } from 'http-response';
import { ProjectService, type ProjectInput } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const projectService = new ProjectService();

/** PATCH /workspaces/{workspaceId}/projects/{projectId} */
export const handleRenameProject = traceAsync(logger, 'orchestrator', 'handleRenameProject', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  input: ProjectInput,
): Promise<Response> => {
  await projectService.renameProject(workspaceId, projectId, input);
  await announce(workspaceId, projectId);
  return noContent(correlationId);
});
