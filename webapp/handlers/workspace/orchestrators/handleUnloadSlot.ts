import { ConnectionService } from 'connection-service';
import { PrinterService } from 'printer-service';
import { noContent } from 'http-response';
import type { AnyCaller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { isConnection } from '../util/callers.js';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();
const printerService = new PrinterService();

/**
 * DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}
 *
 * A connection uses its own ID for the printer, and nothing happens for one
 * that isn't matched.
 */
export const handleUnloadSlot = traceAsync(logger, 'orchestrator', 'handleUnloadSlot', async (
  correlationId: string,
  caller: AnyCaller,
  workspaceId: string,
  printerId: string,
  slot: string,
  expectedSpoolId: string | undefined,
): Promise<Response> => {
  const slotNumber = printerService.toSlotNumber(slot);
  let target = printerId;
  if (isConnection(caller)) {
    const match = await connectionService.matchPrinter(workspaceId, caller.connectionId, printerId);
    const printer = match.status === 'matched' && (await printerService.getPrinter(workspaceId, match.printerId));
    if (!printer) return noContent(correlationId);
    target = printer.id;
  }
  const spoolIds = await printerService.unloadSlot(workspaceId, target, slotNumber, expectedSpoolId);
  if (spoolIds.length > 0) await announce(workspaceId, { type: 'printer.changed', spoolIds });
  return noContent(correlationId);
});
