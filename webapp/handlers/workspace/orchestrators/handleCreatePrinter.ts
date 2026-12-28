import { PrinterService } from 'printer-service';
import { success } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** POST /workspaces/{workspaceId}/printers */
export const handleCreatePrinter = traceAsync(logger, 'orchestrator', 'handleCreatePrinter', async (
  correlationId: string,
  workspaceId: string,
  body: string | undefined,
): Promise<Response> => {
  const input = printerService.toPrinterInput(parseJsonBody(body));
  const printer = await printerService.createPrinter(workspaceId, input);
  await announce(workspaceId, { type: 'printer.changed', spoolIds: [] });
  return success(201, { printer }, correlationId);
});
