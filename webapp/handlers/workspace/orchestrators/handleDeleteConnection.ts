import { ConnectionService } from 'connection-service';
import { noContent } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();

/** DELETE /workspaces/{workspaceId}/connections/{connectionId}. Prints it reported stay. */
export const handleDeleteConnection = traceAsync(logger, 'orchestrator', 'handleDeleteConnection', async (
  correlationId: string,
  workspaceId: string,
  connectionId: string,
): Promise<Response> => {
  await connectionService.deleteConnection(workspaceId, connectionId);
  return noContent(correlationId);
});
