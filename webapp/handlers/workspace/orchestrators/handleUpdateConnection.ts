import { ConnectionService, type ConnectionUpdate } from 'connection-service';
import { PrinterService } from 'printer-service';
import { PrintService } from 'print-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { unmatchedPrinterId } from '../util/callers.js';
import { announce } from '../util/announce.js';
import { notifyNoSpoolNeeded } from '../util/notify.js';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();
const printerService = new PrinterService();
const printService = new PrintService();

/**
 * PATCH /workspaces/{workspaceId}/connections/{connectionId}
 *
 * Leaving a printer out also clears the prints it reported before that, which
 * were waiting for a spool: nobody wants to be asked about them.
 */
export const handleUpdateConnection = traceAsync(logger, 'orchestrator', 'handleUpdateConnection', async (
  correlationId: string,
  workspaceId: string,
  connectionId: string,
  input: ConnectionUpdate,
): Promise<Response> => {
  const printerIds = await printerService.listPrinterIds(workspaceId);
  const connection = await connectionService.updateConnection(workspaceId, connectionId, input, printerIds);

  const leftOut = (input.printers ?? []).filter(({ printerId }) => printerId === null);
  if (leftOut.length > 0) {
    const prints = await printService.stopWaiting(workspaceId, new Set(leftOut.map(({ id }) => unmatchedPrinterId(connectionId, id))));
    await Promise.all([
      announce(workspaceId, { type: 'print.changed', spoolIds: [], waitingChanged: true }),
      notifyNoSpoolNeeded(workspaceId, prints),
    ]);
  }
  return success(200, { connection }, correlationId);
});
