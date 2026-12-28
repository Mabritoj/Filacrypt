import { ConnectionService } from 'connection-service';
import { PrinterService } from 'printer-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();
const printerService = new PrinterService();

/** GET /workspaces/{workspaceId}/connections */
export const handleListConnections = traceAsync(logger, 'orchestrator', 'handleListConnections', async (
  correlationId: string,
  workspaceId: string,
): Promise<Response> => {
  const printerIds = await printerService.listPrinterIds(workspaceId);
  const connections = await connectionService.listConnections(workspaceId, printerIds);
  return success(200, { connections }, correlationId);
});
