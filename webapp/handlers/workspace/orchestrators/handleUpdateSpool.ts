import { SpoolService } from 'spool-service';
import { success, requestError } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const spoolService = new SpoolService();

/** PATCH /workspaces/{workspaceId}/spools/{spoolId} */
export const handleUpdateSpool = traceAsync(logger, 'orchestrator', 'handleUpdateSpool', async (
  correlationId: string,
  workspaceId: string,
  spoolId: string,
  body: string | undefined,
): Promise<Response> => {
  const updates = spoolService.toSpoolUpdate(parseJsonBody(body));
  const spool = await spoolService.updateSpool(workspaceId, spoolId, updates);
  if (!spool) return requestError(404, 'NOT_FOUND', 'Spool not found', correlationId);
  return success(200, { spool }, correlationId);
});
