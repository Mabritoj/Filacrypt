import { success } from 'http-response';
import { ModelService } from 'model-service';
import { ProjectService, type NewFile } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const modelService = new ModelService();
const projectService = new ProjectService();

/** POST /workspaces/{workspaceId}/projects/{projectId}/files */
export const handleAddFile = traceAsync(logger, 'orchestrator', 'handleAddFile', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  input: NewFile,
  addedBy: string,
): Promise<Response> => {
  const { file, replaced } = await projectService.addFile(workspaceId, projectId, input, addedBy);
  await modelService.remove(workspaceId, replaced);
  await announce(workspaceId, projectId);
  return success(201, { file }, correlationId);
});
