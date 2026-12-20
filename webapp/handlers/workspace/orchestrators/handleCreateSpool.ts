import { SpoolService } from 'spool-service';
import { success } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import type { Caller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const spoolService = new SpoolService();

/**
 * POST /workspaces/{workspaceId}/spools
 *
 * workspaceId comes from the path and addedBy from the authorizer, never from
 * the body.
 */
export const handleCreateSpool = traceAsync(logger, 'orchestrator', 'handleCreateSpool', async (
  correlationId: string,
  caller: Caller,
  workspaceId: string,
  body: string | undefined,
): Promise<Response> => {
  const input = spoolService.toSpoolInput(parseJsonBody(body));
  const spool = await spoolService.createSpool(workspaceId, caller.userId, input);
  return success(201, { spool }, correlationId);
});
