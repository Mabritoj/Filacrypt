import { SpoolService } from 'spool-service';
import { success } from '../response.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const spoolService = new SpoolService();

/** GET /workspaces/{workspaceId}/spools */
export const handleListSpools = traceAsync(logger, 'orchestrator', 'handleListSpools', async (correlationId: string, workspaceId: string): Promise<Response> => {
  const spools = await spoolService.listSpools(workspaceId);
  return success(200, { spools }, correlationId);
});
