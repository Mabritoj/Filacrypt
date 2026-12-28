import { correlationIdFor, getPathParam } from 'event-utils';
import { errorResponse, requestError, statusSummary } from 'http-response';
import { runWithCorrelationId, traceRequest } from 'logger';
import { logger } from './util/logger.js';
import { isConnection } from './util/callers.js';
import type { AnyCaller, Caller, WorkspaceEvent, Response } from './types.js';

import { handleGetWorkspace } from './orchestrators/handleGetWorkspace.js';
import { handleUpdateWorkspace } from './orchestrators/handleUpdateWorkspace.js';
import { handleListSpools } from './orchestrators/handleListSpools.js';
import { handleCreateSpool } from './orchestrators/handleCreateSpool.js';
import { handleListSpoolUsage } from './orchestrators/handleListSpoolUsage.js';
import { handleGetSpool } from './orchestrators/handleGetSpool.js';
import { handleUpdateSpool } from './orchestrators/handleUpdateSpool.js';
import { handleDeleteSpool } from './orchestrators/handleDeleteSpool.js';
import { handleListMembers } from './orchestrators/handleListMembers.js';
import { handleInviteMember } from './orchestrators/handleInviteMember.js';
import { handleUpdateMemberRole } from './orchestrators/handleUpdateMemberRole.js';
import { handleUpdateMemberPermissions } from './orchestrators/handleUpdateMemberPermissions.js';
import { handleRemoveMember } from './orchestrators/handleRemoveMember.js';
import { handleListPrinters } from './orchestrators/handleListPrinters.js';
import { handleCreatePrinter } from './orchestrators/handleCreatePrinter.js';
import { handleUpdatePrinter } from './orchestrators/handleUpdatePrinter.js';
import { handleDeletePrinter } from './orchestrators/handleDeletePrinter.js';
import { handleGetSlot } from './orchestrators/handleGetSlot.js';
import { handleLoadSlot } from './orchestrators/handleLoadSlot.js';
import { handleUnloadSlot } from './orchestrators/handleUnloadSlot.js';
import { handleRecordPrint } from './orchestrators/handleRecordPrint.js';
import { handleListWaitingPrints } from './orchestrators/handleListWaitingPrints.js';
import { handleAssignSpool } from './orchestrators/handleAssignSpool.js';
import { handleListConnections } from './orchestrators/handleListConnections.js';
import { handleCreateConnection } from './orchestrators/handleCreateConnection.js';
import { handleUpdateConnection } from './orchestrators/handleUpdateConnection.js';
import { handleDeleteConnection } from './orchestrators/handleDeleteConnection.js';
import { handleReportPrinters } from './orchestrators/handleReportPrinters.js';

// API Gateway only forwards the routes declared in template.yaml, and
// PermissionAuthorizer has already authorized the caller for this workspace
// and route before the event gets here.
const ROUTE = {
  workspace: /^\/workspaces\/[^/]+$/,
  spools: /^\/workspaces\/[^/]+\/spools$/,
  spoolUsage: /^\/workspaces\/[^/]+\/spools\/[^/]+\/usage$/,
  spool: /^\/workspaces\/[^/]+\/spools\/[^/]+$/,
  members: /^\/workspaces\/[^/]+\/members$/,
  memberRole: /^\/workspaces\/[^/]+\/members\/[^/]+\/role$/,
  memberPermissions: /^\/workspaces\/[^/]+\/members\/[^/]+\/permissions$/,
  member: /^\/workspaces\/[^/]+\/members\/[^/]+$/,
  printers: /^\/workspaces\/[^/]+\/printers$/,
  printer: /^\/workspaces\/[^/]+\/printers\/[^/]+$/,
  slot: /^\/workspaces\/[^/]+\/printers\/[^/]+\/slots\/[^/]+$/,
  prints: /^\/workspaces\/[^/]+\/prints$/,
  waitingPrints: /^\/workspaces\/[^/]+\/prints\/needs-spool$/,
  printSpool: /^\/workspaces\/[^/]+\/prints\/[^/]+\/slots\/[^/]+\/spool$/,
  connections: /^\/workspaces\/[^/]+\/connections$/,
  connection: /^\/workspaces\/[^/]+\/connections\/[^/]+$/,
  connectionPrinters: /^\/workspaces\/[^/]+\/connections\/[^/]+\/printers$/,
};

const KNOWN_PATHS = Object.values(ROUTE);

/**
 * One correlation ID per API call: API Gateway's request ID, shared with the
 * permission authorizer. Every log line written while the request runs, by any
 * orchestrator or service, carries it; the response returns it as
 * X-Correlation-Id.
 */
export const handler = (event: WorkspaceEvent): Promise<Response> => {
  const correlationId = correlationIdFor(event);
  const request = { method: event.requestContext.http.method, path: event.rawPath };
  return runWithCorrelationId(correlationId, () =>
    traceRequest(logger, request, () => route(event, correlationId), statusSummary),
  );
};

/** The person calling. The authorizer lets no connection through to a route that asks for one. */
function personOf(caller: AnyCaller): Caller {
  if (isConnection(caller)) throw new Error('A connection reached a route for people');
  return caller;
}

async function route(event: WorkspaceEvent, correlationId: string): Promise<Response> {
  const method = event.requestContext.http.method;
  const path = event.rawPath;
  const caller = event.requestContext.authorizer.lambda;
  const workspaceId = () => getPathParam(event, 'workspaceId');
  const spoolId = () => getPathParam(event, 'spoolId');
  const userId = () => getPathParam(event, 'userId');
  const printerId = () => getPathParam(event, 'printerId');
  const connectionId = () => getPathParam(event, 'connectionId');
  const slot = () => getPathParam(event, 'slot');

  // The client-facing message when a route fails unexpectedly. Each route
  // keeps the message it has always had, since the frontend shows it.
  let failure = 'Internal server error';

  try {
    if (ROUTE.workspace.test(path)) {
      if (method === 'GET') {
        failure = 'Failed to load workspace';
        return await handleGetWorkspace(correlationId, personOf(caller), workspaceId());
      }
      if (method === 'PATCH') {
        failure = 'Failed to update workspace';
        return await handleUpdateWorkspace(correlationId, personOf(caller), workspaceId(), event.body);
      }
    }

    if (ROUTE.spools.test(path)) {
      if (method === 'GET') {
        failure = 'Failed to list spools';
        return await handleListSpools(correlationId, workspaceId());
      }
      if (method === 'POST') {
        failure = 'Failed to create spool';
        return await handleCreateSpool(correlationId, personOf(caller), workspaceId(), event.body);
      }
    }

    // Before the spool-by-id route: /usage is a sub-resource of a spool.
    if (ROUTE.spoolUsage.test(path) && method === 'GET') {
      failure = 'Failed to list usage events';
      return await handleListSpoolUsage(correlationId, workspaceId(), spoolId());
    }

    if (ROUTE.spool.test(path)) {
      if (method === 'GET') {
        failure = 'Failed to get spool';
        return await handleGetSpool(correlationId, workspaceId(), spoolId());
      }
      if (method === 'PATCH') {
        failure = 'Failed to update spool';
        return await handleUpdateSpool(correlationId, personOf(caller), workspaceId(), spoolId(), event.body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to delete spool';
        return await handleDeleteSpool(correlationId, workspaceId(), spoolId());
      }
    }

    if (ROUTE.members.test(path)) {
      if (method === 'GET') {
        failure = 'Failed to list members';
        return await handleListMembers(correlationId, workspaceId());
      }
      if (method === 'POST') {
        failure = 'Failed to add member';
        return await handleInviteMember(correlationId, workspaceId(), event.body);
      }
    }

    if (ROUTE.memberRole.test(path) && method === 'PATCH') {
      failure = 'Failed to update role';
      return await handleUpdateMemberRole(correlationId, workspaceId(), userId(), event.body);
    }

    if (ROUTE.memberPermissions.test(path) && method === 'PATCH') {
      failure = 'Failed to update permissions';
      return await handleUpdateMemberPermissions(correlationId, workspaceId(), userId(), event.body);
    }

    if (ROUTE.member.test(path) && method === 'DELETE') {
      failure = 'Failed to remove member';
      return await handleRemoveMember(correlationId, workspaceId(), userId());
    }

    if (ROUTE.printers.test(path)) {
      if (method === 'GET') {
        failure = 'Failed to list printers';
        return await handleListPrinters(correlationId, caller, workspaceId());
      }
      if (method === 'POST') {
        failure = 'Failed to add printer';
        return await handleCreatePrinter(correlationId, workspaceId(), event.body);
      }
    }

    if (ROUTE.printer.test(path)) {
      if (method === 'PATCH') {
        failure = 'Failed to update printer';
        return await handleUpdatePrinter(correlationId, workspaceId(), printerId(), event.body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to remove printer';
        return await handleDeletePrinter(correlationId, workspaceId(), printerId());
      }
    }

    if (ROUTE.slot.test(path)) {
      if (method === 'GET') {
        failure = 'Failed to load slot';
        return await handleGetSlot(correlationId, workspaceId(), printerId(), slot());
      }
      if (method === 'PUT') {
        failure = 'Failed to load spool';
        return await handleLoadSlot(correlationId, caller, workspaceId(), printerId(), slot(), event.body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to unload spool';
        return await handleUnloadSlot(correlationId, caller, workspaceId(), printerId(), slot(), event.queryStringParameters?.expectedSpoolId);
      }
    }

    if (ROUTE.prints.test(path) && method === 'POST') {
      failure = 'Failed to record print';
      return await handleRecordPrint(correlationId, caller, workspaceId(), event.body);
    }

    if (ROUTE.waitingPrints.test(path) && method === 'GET') {
      failure = 'Failed to list prints that need a spool';
      return await handleListWaitingPrints(correlationId, workspaceId());
    }

    if (ROUTE.printSpool.test(path) && method === 'PUT') {
      failure = 'Failed to move print to a spool';
      return await handleAssignSpool(correlationId, workspaceId(), getPathParam(event, 'printId'), slot(), event.body);
    }

    if (ROUTE.connections.test(path)) {
      if (method === 'GET') {
        failure = 'Failed to list connections';
        return await handleListConnections(correlationId, workspaceId());
      }
      if (method === 'POST') {
        failure = 'Failed to add connection';
        return await handleCreateConnection(correlationId, personOf(caller), workspaceId(), event.body);
      }
    }

    if (ROUTE.connection.test(path)) {
      if (method === 'PATCH') {
        failure = 'Failed to update connection';
        return await handleUpdateConnection(correlationId, workspaceId(), connectionId(), event.body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to disconnect';
        return await handleDeleteConnection(correlationId, workspaceId(), connectionId());
      }
    }

    if (ROUTE.connectionPrinters.test(path) && method === 'PUT') {
      failure = 'Failed to report printers';
      return await handleReportPrinters(correlationId, workspaceId(), connectionId(), event.body);
    }

    // A known resource with an unsupported method is a 405; anything else a 404.
    if (KNOWN_PATHS.some((pattern) => pattern.test(path))) {
      logger.warning('Method not allowed', { method, path });
      return requestError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed', correlationId);
    }

    logger.warning('No route matched', { method, path });
    return requestError(404, 'NOT_FOUND', 'Not found', correlationId);
  } catch (err) {
    const response = errorResponse(err, failure, correlationId);
    const { statusCode } = response;
    if (statusCode >= 500) {
      logger.error('Workspace request failed', { method, path, error: (err as Error)?.message });
    } else {
      logger.warning('Workspace request rejected', { method, path, statusCode, reason: (err as Error)?.message });
    }
    return response;
  }
}
