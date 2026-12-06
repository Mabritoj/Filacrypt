import { randomUUID } from 'crypto';
import { getUserId } from 'event-utils';
import { statusCodeFor, errorCodeFor, clientMessageFor, detailsFor } from 'domain-errors';
import { requestError } from './response.js';
import { signUpClaims } from './util/http.js';
import { logger } from './util/logger.js';
import type { IdentityEvent, Response } from './types.js';

import { handleGetDeletionImpact } from './orchestrators/handleGetDeletionImpact.js';
import { handleGetMe } from './orchestrators/handleGetMe.js';
import { handleUpdatePreferences } from './orchestrators/handleUpdatePreferences.js';
import { handleDeleteMe } from './orchestrators/handleDeleteMe.js';
import { handleSetupUser } from './orchestrators/handleSetupUser.js';

// API Gateway only forwards the routes declared in template.yaml, each behind
// the Cognito JWT authorizer, so the caller is always a signed-in user.
const ROUTE = {
  deletionImpact: '/me/deletion-impact',
  me: '/me',
  setup: '/user/setup',
  userPrefix: '/user',
};

export const handler = async (event: IdentityEvent): Promise<Response> => {
  const correlationId = event.headers?.['x-correlation-id'] || randomUUID();
  const method = event.requestContext.http.method;
  const path = event.rawPath;
  const userId = () => getUserId(event);

  logger.info('Incoming request', { method, path, correlationId });

  // The client-facing message when a route fails unexpectedly. Each route
  // keeps the message it has always had, since the frontend shows it.
  let failure = 'Internal server error';

  try {
    // Matched before /me. Dispatched for any method, as before; API Gateway only routes GET.
    if (path === ROUTE.deletionImpact) {
      failure = 'Failed to compute deletion impact';
      return await handleGetDeletionImpact(correlationId, userId());
    }

    if (path === ROUTE.me) {
      if (method === 'GET') {
        failure = 'Failed to fetch current user';
        return await handleGetMe(correlationId, userId());
      }
      if (method === 'PATCH') {
        failure = 'Failed to update user preferences';
        return await handleUpdatePreferences(correlationId, userId(), event.body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to delete account';
        return await handleDeleteMe(correlationId, userId(), event.body);
      }
      return methodNotAllowed(method, path, correlationId);
    }

    // Anything under /user that isn't POST /user/setup is a 405, as before.
    if (path.startsWith(ROUTE.userPrefix)) {
      if (path === ROUTE.setup && method === 'POST') {
        failure = 'Failed to set up user';
        return await handleSetupUser(correlationId, signUpClaims(event), event.body);
      }
      return methodNotAllowed(method, path, correlationId);
    }

    logger.warning('No route matched', { method, path, correlationId });
    return requestError(404, 'NOT_FOUND', 'Not found', correlationId);
  } catch (err) {
    const statusCode = statusCodeFor(err, 500);
    if (statusCode >= 500) {
      logger.error('Identity request failed', { method, path, correlationId, error: (err as Error)?.message });
    } else {
      logger.warning('Identity request rejected', { method, path, statusCode, reason: (err as Error)?.message, correlationId });
    }
    return requestError(statusCode, errorCodeFor(err), clientMessageFor(err, failure), correlationId, detailsFor(err));
  }
};

function methodNotAllowed(method: string, path: string, correlationId: string): Response {
  logger.warning('Method not allowed', { method, path, correlationId });
  return requestError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed', correlationId);
}
