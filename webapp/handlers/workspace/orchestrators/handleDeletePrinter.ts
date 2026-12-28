import { PrinterService } from 'printer-service';
import { noContent } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** DELETE /workspaces/{workspaceId}/printers/{printerId}. Its spools are unloaded, not deleted. */
export const handleDeletePrinter = traceAsync(logger, 'orchestrator', 'handleDeletePrinter', async (
  correlationId: string,
  workspaceId: string,
  printerId: string,
): Promise<Response> => {
  const spoolIds = await printerService.deletePrinter(workspaceId, printerId);
  await announce(workspaceId, { type: 'printer.changed', spoolIds });
  return noContent(correlationId);
});
