import { ConnectionService, type ConnectionInput } from 'connection-service';
import { success } from 'http-response';
import type { Caller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();

/** POST /workspaces/{workspaceId}/connections. The only response that ever has the key. */
export const handleCreateConnection = traceAsync(logger, 'orchestrator', 'handleCreateConnection', async (
  correlationId: string,
  caller: Caller,
  workspaceId: string,
  input: ConnectionInput,
): Promise<Response> => {
  const { connection, key } = await connectionService.createConnection(workspaceId, input, caller.userId);
  return success(201, { connection, key }, correlationId);
});
