import { SpoolService } from 'spool-service';
import { UsageService } from 'usage-service';
import { success, requestError } from '../response.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const spoolService = new SpoolService();
const usageService = new UsageService();

/**
 * GET /workspaces/{workspaceId}/spools/{spoolId}/usage
 *
 * 1. Confirm the spool belongs to this workspace. Usage events are keyed by
 *    spool, not nested under the workspace, so skipping this would let a
 *    member of a DIFFERENT workspace read this spool's usage just by knowing
 *    its id.
 * 2. Only then read its usage events.
 */
export const handleListSpoolUsage = traceAsync(logger, 'orchestrator', 'handleListSpoolUsage', async (correlationId: string, workspaceId: string, spoolId: string): Promise<Response> => {
  const spool = await spoolService.getSpool(workspaceId, spoolId);
  if (!spool) return requestError(404, 'NOT_FOUND', 'Spool not found', correlationId);

  const usageEvents = await usageService.listUsageEvents(spoolId);
  return success(200, { usageEvents }, correlationId);
});
