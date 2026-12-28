import { correlationIdFor, getUserId } from 'event-utils';
import { errorResponse, requestError, statusSummary } from 'http-response';
import { inputsOf } from './util/inputs.js';
import { signUpClaims } from './util/signUpClaims.js';
import { runWithCorrelationId, traceRequest } from 'logger';
import { logger } from './util/logger.js';
import type { IdentityEvent, Response } from './types.js';

import { handleGetDeletionImpact } from './orchestrators/handleGetDeletionImpact.js';
import { handleGetNotificationSettings } from './orchestrators/handleGetNotificationSettings.js';
import { handleListNotifications } from './orchestrators/handleListNotifications.js';
import { handleReadNotifications } from './orchestrators/handleReadNotifications.js';
import { handleUpdateNotificationSettings } from './orchestrators/handleUpdateNotificationSettings.js';
import { handleGetMe } from './orchestrators/handleGetMe.js';
import { handleUpdatePreferences } from './orchestrators/handleUpdatePreferences.js';
import { handleDeleteMe } from './orchestrators/handleDeleteMe.js';
import { handleSetupUser } from './orchestrators/handleSetupUser.js';

// API Gateway only forwards the routes declared in template.yaml, each behind
// the Cognito JWT authorizer, so the caller is always a signed-in user.
const ROUTE = {
  deletionImpact: '/me/deletion-impact',
  notifications: '/me/notifications',
  notificationSettings: '/me/notification-settings',
  me: '/me',
  setup: '/user/setup',
  userPrefix: '/user',
};

/**
 * One correlation ID per API call: API Gateway's request ID, shared with the
 * permission authorizer. Every log line written while the request runs, by any
 * orchestrator or service, carries it; the response returns it as
 * X-Correlation-Id.
 */
export const handler = (event: IdentityEvent): Promise<Response> => {
  const correlationId = correlationIdFor(event);
  const request = { method: event.requestContext.http.method, path: event.rawPath };
  return runWithCorrelationId(correlationId, () =>
    traceRequest(logger, request, () => route(event, correlationId), statusSummary),
  );
};

async function route(event: IdentityEvent, correlationId: string): Promise<Response> {
  const method = event.requestContext.http.method;
  const path = event.rawPath;
  const userId = () => getUserId(event);
  const read = inputsOf(event);

  // The client-facing message when a route fails unexpectedly. Each route
  // keeps the message it has always had, since the frontend shows it.
  let failure = 'Internal server error';

  try {
    // Matched before /me. Dispatched for any method, as before; API Gateway only routes GET.
    if (path === ROUTE.deletionImpact) {
      failure = 'Failed to compute deletion impact';
      return await handleGetDeletionImpact(correlationId, userId());
    }

    if (path === ROUTE.notifications) {
      if (method === 'GET') {
        failure = 'Failed to fetch notifications';
        const { query } = read('GET /me/notifications');
        return await handleListNotifications(correlationId, userId(), query.workspaceId);
      }
      if (method === 'PATCH') {
        failure = 'Failed to mark notifications as read';
        const { body } = read('PATCH /me/notifications');
        return await handleReadNotifications(correlationId, userId(), body.readIds);
      }
      return methodNotAllowed(method, path, correlationId);
    }

    if (path === ROUTE.notificationSettings) {
      if (method === 'GET') {
        failure = 'Failed to fetch notification settings';
        return await handleGetNotificationSettings(correlationId, userId());
      }
      if (method === 'PATCH') {
        failure = 'Failed to update notification settings';
        const { body } = read('PATCH /me/notification-settings');
        return await handleUpdateNotificationSettings(correlationId, userId(), body);
      }
      return methodNotAllowed(method, path, correlationId);
    }

    if (path === ROUTE.me) {
      if (method === 'GET') {
        failure = 'Failed to fetch current user';
        return await handleGetMe(correlationId, userId());
      }
      if (method === 'PATCH') {
        failure = 'Failed to update user preferences';
        const { body } = read('PATCH /me');
        return await handleUpdatePreferences(correlationId, userId(), body.preferences);
      }
      if (method === 'DELETE') {
        failure = 'Failed to delete account';
        const { body } = read('DELETE /me');
        return await handleDeleteMe(correlationId, userId(), body.workspaceResolutions);
      }
      return methodNotAllowed(method, path, correlationId);
    }

    // Anything under /user that isn't POST /user/setup is a 405, as before.
    if (path.startsWith(ROUTE.userPrefix)) {
      if (path === ROUTE.setup && method === 'POST') {
        failure = 'Failed to set up user';
        const { body } = read('POST /user/setup');
        return await handleSetupUser(correlationId, signUpClaims(event), body);
      }
      return methodNotAllowed(method, path, correlationId);
    }

    logger.warning('No route matched', { method, path });
    return requestError(404, 'NOT_FOUND', 'Not found', correlationId);
  } catch (err) {
    const response = errorResponse(err, failure, correlationId);
    const { statusCode } = response;
    if (statusCode >= 500) {
      logger.error('Identity request failed', { method, path, error: (err as Error)?.message });
    } else {
      logger.warning('Identity request rejected', { method, path, statusCode, reason: (err as Error)?.message });
    }
    return response;
  }
}

function methodNotAllowed(method: string, path: string, correlationId: string): Response {
  logger.warning('Method not allowed', { method, path });
  return requestError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed', correlationId);
}
