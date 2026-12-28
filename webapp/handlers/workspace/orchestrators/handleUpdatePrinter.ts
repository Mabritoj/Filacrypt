import { PrinterService } from 'printer-service';
import { success } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** PATCH /workspaces/{workspaceId}/printers/{printerId} */
export const handleUpdatePrinter = traceAsync(logger, 'orchestrator', 'handleUpdatePrinter', async (
  correlationId: string,
  workspaceId: string,
  printerId: string,
  body: string | undefined,
): Promise<Response> => {
  const updates = printerService.toPrinterUpdate(parseJsonBody(body));
  const printer = await printerService.updatePrinter(workspaceId, printerId, updates);
  await announce(workspaceId, { type: 'printer.changed', spoolIds: [] });
  return success(200, { printer }, correlationId);
});
