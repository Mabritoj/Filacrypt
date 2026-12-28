import { PrinterService } from 'printer-service';
import { noContent } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** DELETE /workspaces/{workspaceId}/printers/{printerId}. Its spools are unloaded, not deleted. */
export const handleDeletePrinter = traceAsync(logger, 'orchestrator', 'handleDeletePrinter', async (
  correlationId: string,
  workspaceId: string,
  printerId: string,
): Promise<Response> => {
  await printerService.deletePrinter(workspaceId, printerId);
  return noContent(correlationId);
});
