import { PrinterService } from 'printer-service';
import { PrintService } from 'print-service';
import { success } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();
const printService = new PrintService();

/** PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool */
export const handleAssignSpool = traceAsync(logger, 'orchestrator', 'handleAssignSpool', async (
  correlationId: string,
  workspaceId: string,
  printId: string,
  slot: string,
  body: string | undefined,
): Promise<Response> => {
  const slotNumber = printerService.toSlotNumber(slot);
  const input = printService.toAssignmentInput(parseJsonBody(body));
  const print = await printService.assignSpool(workspaceId, printId, slotNumber, input);
  return success(200, { print }, correlationId);
});
