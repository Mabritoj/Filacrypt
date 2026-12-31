import { success } from 'http-response';
import { ProjectService } from 'project-service';
import { SpoolService } from 'spool-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { chosenSpools, withExistingSpools } from '../util/spoolChoices.js';
import { logger } from '../util/logger.js';

const projectService = new ProjectService();
const spoolService = new SpoolService();

/** GET /workspaces/{workspaceId}/projects. Pictures of files are left out. */
export const handleListProjects = traceAsync(logger, 'orchestrator', 'handleListProjects', async (
  correlationId: string,
  workspaceId: string,
): Promise<Response> => {
  const projects = await projectService.listProjects(workspaceId);
  const spools = await spoolService.findExisting(workspaceId, chosenSpools(projects));
  return success(200, { projects: projects.map((project) => withExistingSpools(project, spools)) }, correlationId);
});
