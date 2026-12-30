import { success } from 'http-response';
import { ProjectService, type ProjectInput } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const projectService = new ProjectService();

/** POST /workspaces/{workspaceId}/projects */
export const handleCreateProject = traceAsync(logger, 'orchestrator', 'handleCreateProject', async (
  correlationId: string,
  workspaceId: string,
  input: ProjectInput,
  createdBy: string,
): Promise<Response> => {
  const project = await projectService.createProject(workspaceId, input, createdBy);
  await announce(workspaceId, project.id);
  return success(201, { project }, correlationId);
});
