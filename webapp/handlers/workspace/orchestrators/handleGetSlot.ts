import { PrinterService } from 'printer-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** GET /workspaces/{workspaceId}/printers/{printerId}/slots/{slot} */
export const handleGetSlot = traceAsync(logger, 'orchestrator', 'handleGetSlot', async (
  correlationId: string,
  workspaceId: string,
  printerId: string,
  slot: string,
): Promise<Response> => {
  const details = await printerService.getSlot(workspaceId, printerId, printerService.toSlotNumber(slot));
  return success(200, { slot: details }, correlationId);
});
