import { noContent } from 'http-response';
import { ProjectService } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const projectService = new ProjectService();

/** DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId} */
export const handleDeleteFile = traceAsync(logger, 'orchestrator', 'handleDeleteFile', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  fileId: string,
): Promise<Response> => {
  await projectService.deleteFile(workspaceId, projectId, fileId);
  await announce(workspaceId, projectId);
  return noContent(correlationId);
});
