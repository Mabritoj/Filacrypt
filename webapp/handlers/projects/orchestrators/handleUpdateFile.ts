import { success } from 'http-response';
import { ProjectService, type FileChange } from 'project-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const projectService = new ProjectService();

/** PATCH /workspaces/{workspaceId}/projects/{projectId}/files/{fileId} */
export const handleUpdateFile = traceAsync(logger, 'orchestrator', 'handleUpdateFile', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  fileId: string,
  updates: FileChange,
): Promise<Response> => {
  const file = await projectService.updateFile(workspaceId, projectId, fileId, updates);
  await announce(workspaceId, projectId);
  return success(200, { file }, correlationId);
});
