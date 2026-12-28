import { correlationIdFor } from 'event-utils';
import { runWithCorrelationId, traceRequest } from 'logger';
import { verifyBearerToken, UnauthorizedError } from 'workspace-auth';
import { handleAuthorize } from './orchestrators/handleAuthorize.js';
import { handleAuthorizeConnection } from './orchestrators/handleAuthorizeConnection.js';
import { isConnectionKey } from './util/connectionKey.js';
import { deny } from './util/decision.js';
import { logger } from './util/logger.js';
import type { AuthorizerEvent, AuthorizerResult } from './types.js';

/**
 * Web layer for the HTTP API's PermissionAuthorizer (payload 2.0, simple
 * responses). Its correlation ID is API Gateway's request ID: the same one the
 * handler serving this request uses, so the decision line and the handler's
 * lines share it. A failed token check is a plain denial; any other error is
 * logged and re-thrown so API Gateway answers 500 rather than silently denying.
 */
export const handler = (event: AuthorizerEvent): Promise<AuthorizerResult> => {
  const correlationId = correlationIdFor(event);
  return runWithCorrelationId(correlationId, () =>
    traceRequest(logger, { routeKey: event.routeKey }, () => authorize(event, correlationId), (result) => ({
      authorized: result.isAuthorized,
    })),
  );
};

async function authorize(event: AuthorizerEvent, correlationId: string): Promise<AuthorizerResult> {
  const workspaceId = event.pathParameters?.workspaceId;
  const authorization = event.headers?.authorization ?? event.headers?.Authorization;

  try {
    if (isConnectionKey(authorization)) {
      if (!workspaceId) return deny({ routeKey: event.routeKey }, 'MISSING_WORKSPACE');
      return await handleAuthorizeConnection(authorization, workspaceId, event.routeKey, event.pathParameters?.connectionId);
    }

    let userId: string;
    try {
      userId = await verifyBearerToken(authorization);
    } catch (err) {
      // The verifier's message only (e.g. "Invalid token"), never the token.
      if (err instanceof UnauthorizedError) return deny({ routeKey: event.routeKey, workspaceId }, 'INVALID_TOKEN', { detail: err.message });
      throw err;
    }

    if (!workspaceId) return deny({ routeKey: event.routeKey, userId }, 'MISSING_WORKSPACE');

    return await handleAuthorize(correlationId, userId, workspaceId, event.routeKey, event.pathParameters?.userId);
  } catch (err) {
    logger.error('Authorizer failed', {
      routeKey: event.routeKey,
      errorName: (err as Error)?.name,
      errorMessage: (err as Error)?.message,
    });
    throw err;
  }
}
