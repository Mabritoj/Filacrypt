import { SpoolService } from 'spool-service';
import { success, requestError } from '../response.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const spoolService = new SpoolService();

/** GET /workspaces/{workspaceId}/spools/{spoolId} */
export const handleGetSpool = traceAsync(logger, 'orchestrator', 'handleGetSpool', async (correlationId: string, workspaceId: string, spoolId: string): Promise<Response> => {
  const spool = await spoolService.getSpool(workspaceId, spoolId);
  if (!spool) return requestError(404, 'NOT_FOUND', 'Spool not found', correlationId);
  return success(200, { spool }, correlationId);
});
