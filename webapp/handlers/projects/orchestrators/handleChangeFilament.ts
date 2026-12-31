import { httpError } from 'domain-errors';
import { noContent } from 'http-response';
import { ProjectService, type FilamentChange } from 'project-service';
import { SpoolService } from 'spool-service';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const projectService = new ProjectService();
const spoolService = new SpoolService();

/** PUT /workspaces/{workspaceId}/projects/{projectId}/filament. Nothing changes on the spools themselves. */
export const handleChangeFilament = traceAsync(logger, 'orchestrator', 'handleChangeFilament', async (
  correlationId: string,
  workspaceId: string,
  projectId: string,
  input: FilamentChange,
): Promise<Response> => {
  const { spoolIds = [] } = input;
  const existing = await spoolService.findExisting(workspaceId, spoolIds);
  if (spoolIds.some((id) => !existing.has(id))) throw httpError(404, 'NOT_FOUND', 'Spool not found');
  await projectService.changeFilament(workspaceId, projectId, input);
  await announce(workspaceId, projectId);
  return noContent(correlationId);
});
