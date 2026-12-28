import { PrinterService } from 'printer-service';
import { noContent } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot} */
export const handleUnloadSlot = traceAsync(logger, 'orchestrator', 'handleUnloadSlot', async (
  correlationId: string,
  workspaceId: string,
  printerId: string,
  slot: string,
  expectedSpoolId: string | undefined,
): Promise<Response> => {
  await printerService.unloadSlot(workspaceId, printerId, printerService.toSlotNumber(slot), expectedSpoolId);
  return noContent(correlationId);
});
