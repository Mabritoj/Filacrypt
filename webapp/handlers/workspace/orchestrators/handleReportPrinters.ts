import { ConnectionService } from 'connection-service';
import { PrinterService } from 'printer-service';
import { success } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();
const printerService = new PrinterService();

/** PUT /workspaces/{workspaceId}/connections/{connectionId}/printers. Only that connection may. */
export const handleReportPrinters = traceAsync(logger, 'orchestrator', 'handleReportPrinters', async (
  correlationId: string,
  workspaceId: string,
  connectionId: string,
  body: string | undefined,
): Promise<Response> => {
  const report = connectionService.toPrinterReport(parseJsonBody(body));
  const printerIds = await printerService.listPrinterIds(workspaceId);
  const printers = await connectionService.reportPrinters(workspaceId, connectionId, report, printerIds);
  return success(200, { printers }, correlationId);
});
