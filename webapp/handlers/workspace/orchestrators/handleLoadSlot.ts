import { PrinterService } from 'printer-service';
import { success } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Caller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();

/** PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot} */
export const handleLoadSlot = traceAsync(logger, 'orchestrator', 'handleLoadSlot', async (
  correlationId: string,
  caller: Caller,
  workspaceId: string,
  printerId: string,
  slot: string,
  body: string | undefined,
): Promise<Response> => {
  const slotNumber = printerService.toSlotNumber(slot);
  const input = printerService.toLoadInput(parseJsonBody(body));
  const loaded = await printerService.loadSpool(workspaceId, printerId, slotNumber, input, caller.userId);
  return success(200, { loaded }, correlationId);
});
