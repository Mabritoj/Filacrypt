import { ConnectionService } from 'connection-service';
import { ROUTE_REQUIREMENTS } from '../util/routeRequirements.js';
import { allowConnection, deny } from '../util/decision.js';
import type { AuthorizerResult } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();

/**
 * The same decision for a connection's key instead of a person's token: only
 * routes that say so accept one, and only for its own workspace. Nothing is
 * cached, so a key stops working on the first request after "Disconnect".
 */
export const handleAuthorizeConnection = traceAsync(logger, 'orchestrator', 'handleAuthorizeConnection', async (
  authorization: string,
  workspaceId: string,
  routeKey: string,
  pathConnectionId: string | undefined,
): Promise<AuthorizerResult> => {
  const request = { routeKey, workspaceId };

  const requirement = ROUTE_REQUIREMENTS[routeKey];
  if (!requirement) return deny(request, 'UNKNOWN_ROUTE');
  if (requirement.kind !== 'connectionItself' && !requirement.connections) return deny(request, 'PEOPLE_ONLY');

  const connection = await connectionService.verifyKey(workspaceId, authorization);
  if (!connection) return deny(request, 'INVALID_KEY');
  if (requirement.kind === 'connectionItself' && pathConnectionId !== connection.id) {
    return deny(request, 'OTHER_CONNECTION', { connectionId: connection.id });
  }
  return allowConnection(request, connection);
});
