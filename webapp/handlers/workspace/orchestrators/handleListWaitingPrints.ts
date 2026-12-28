import { PrintService } from 'print-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const printService = new PrintService();

/** GET /workspaces/{workspaceId}/prints/needs-spool */
export const handleListWaitingPrints = traceAsync(logger, 'orchestrator', 'handleListWaitingPrints', async (
  correlationId: string,
  workspaceId: string,
): Promise<Response> => {
  const waiting = await printService.listWaiting(workspaceId);
  return success(200, { waiting }, correlationId);
});
