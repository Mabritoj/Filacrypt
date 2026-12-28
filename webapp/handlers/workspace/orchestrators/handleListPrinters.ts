import { PrinterService } from 'printer-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** GET /workspaces/{workspaceId}/printers */
export const handleListPrinters = traceAsync(logger, 'orchestrator', 'handleListPrinters', async (
  correlationId: string,
  workspaceId: string,
): Promise<Response> => {
  const printers = await printerService.listPrinters(workspaceId);
  return success(200, { printers }, correlationId);
});
