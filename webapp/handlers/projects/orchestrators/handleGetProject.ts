import { httpError } from 'domain-errors';
import { success } from 'http-response';
import { ProjectService } from 'project-service';
import { SpoolService } from 'spool-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { chosenSpools, withExistingSpools } from '../util/spoolChoices.js';
import { logger } from '../util/logger.js';

const projectService = new ProjectService();
const spoolService = new SpoolService();

/** GET /workspaces/{workspaceId}/projects/{projectId} */
export const handleGetProject = traceAsync(logger, 'orchestrator', 'handleGetProject', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
): Promise<Response> => {
  const project = await projectService.getProject(workspaceId, projectId);
  if (!project) throw httpError(404, 'NOT_FOUND', 'Project not found');
  const spools = await spoolService.findExisting(workspaceId, chosenSpools([project]));
  return success(200, { project: withExistingSpools(project, spools) }, correlationId);
});
