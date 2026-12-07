import { randomUUID } from 'crypto';
import { verifyBearerToken, UnauthorizedError } from 'workspace-auth';
import { handleAuthorize } from './orchestrators/handleAuthorize.js';
import { logger } from './util/logger.js';
import { DENY, type AuthorizerEvent, type AuthorizerResult } from './types.js';

/**
 * Web layer for the HTTP API's PermissionAuthorizer (payload 2.0, simple
 * responses). A failed token check is a plain denial; any other error is
 * re-thrown so API Gateway answers 500 rather than silently denying.
 */
export const handler = async (event: AuthorizerEvent): Promise<AuthorizerResult> => {
  const correlationId = event.headers?.['x-correlation-id'] || randomUUID();

  try {
    let userId: string;
    try {
      userId = await verifyBearerToken(event.headers?.authorization ?? event.headers?.Authorization);
    } catch (err) {
      if (err instanceof UnauthorizedError) return DENY;
      throw err;
    }

    const workspaceId = event.pathParameters?.workspaceId;
    if (!workspaceId) return DENY;

    return await handleAuthorize(correlationId, userId, workspaceId, event.routeKey, event.pathParameters?.userId);
  } catch (err) {
    logger.error('Authorizer failed', {
      correlationId,
      routeKey: event.routeKey,
      errorName: (err as Error)?.name,
      errorMessage: (err as Error)?.message,
    });
    throw err;
  }
};
