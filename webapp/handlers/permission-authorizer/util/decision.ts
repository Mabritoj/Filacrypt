import { logger } from './logger.js';
import { DENY, type AuthorizerResult } from '../types.js';

/**
 * Why a request was denied. Logged only: API Gateway answers every denial
 * with the same 403, so the client never sees the reason.
 */
export type DenyReason =
  | 'INVALID_TOKEN' //                missing, malformed, expired or wrong-audience token
  | 'MISSING_WORKSPACE' //            no workspaceId path parameter
  | 'MALFORMED_ID' //                 a workspaceId or userId in the path that can't be one of ours
  | 'UNKNOWN_ROUTE' //                routeKey not in ROUTE_REQUIREMENTS
  | 'NOT_A_MEMBER' //                 caller isn't a member of the workspace
  | 'ROLE_REQUIRED' //                route needs owner/admin (or owner only)
  | 'FILAMENT_PERMISSION_MISSING' //  member lacks the route's filament:<action>
  | 'MISSING_TARGET_USER' //          remove-member route without a userId
  | 'CANNOT_REMOVE_OWNER' //          remove-member route targeting the owner
  | 'CONNECTION_ONLY' //              a person on a route for connections
  | 'PEOPLE_ONLY' //                  a connection on a route that doesn't accept them
  | 'INVALID_KEY' //                  not a key of a connection in this workspace
  | 'OTHER_CONNECTION'; //            a connection on another one's route

/** What every decision line records about the request. */
export interface DecisionContext {
  routeKey: string;
  workspaceId?: string;
  userId?: string;
}

/**
 * Every authorization decision writes exactly one log line, under the
 * request's correlation ID (shared with the handler that serves the request).
 */
export function allow(context: DecisionContext & { userId: string }, role: string): AuthorizerResult {
  logger.info('Request authorized', { ...context, role });
  return { isAuthorized: true, context: { userId: context.userId, role } };
}

export function allowConnection(context: DecisionContext, { id: connectionId, name: connectionName }: { id: string; name: string }): AuthorizerResult {
  logger.info('Request authorized', { ...context, connectionId });
  return { isAuthorized: true, context: { connectionId, connectionName } };
}

export function deny(context: DecisionContext, reason: DenyReason, details: Record<string, unknown> = {}): AuthorizerResult {
  logger.warning('Request denied', { ...context, reason, ...details });
  return DENY;
}
