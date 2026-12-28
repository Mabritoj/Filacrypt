import { ConnectionService } from 'connection-service';
import { PrinterService } from 'printer-service';
import { success } from 'http-response';
import type { AnyCaller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { isConnection } from '../util/callers.js';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();
const printerService = new PrinterService();

/** GET /workspaces/{workspaceId}/printers */
export const handleListPrinters = traceAsync(logger, 'orchestrator', 'handleListPrinters', async (
  correlationId: string,
  caller: AnyCaller,
  workspaceId: string,
): Promise<Response> => {
  if (isConnection(caller)) await connectionService.markUsed(workspaceId, caller.connectionId);
  const printers = await printerService.listPrinters(workspaceId);
  return success(200, { printers }, correlationId);
});
