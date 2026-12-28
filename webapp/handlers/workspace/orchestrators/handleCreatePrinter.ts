import { PrinterService, type PrinterInput } from 'printer-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** POST /workspaces/{workspaceId}/printers */
export const handleCreatePrinter = traceAsync(logger, 'orchestrator', 'handleCreatePrinter', async (
  correlationId: string,
  workspaceId: string,
  input: PrinterInput,
): Promise<Response> => {
  const printer = await printerService.createPrinter(workspaceId, input);
  await announce(workspaceId, { type: 'printer.changed', spoolIds: [] });
  return success(201, { printer }, correlationId);
});
