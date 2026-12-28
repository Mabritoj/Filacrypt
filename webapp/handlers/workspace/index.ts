import { correlationIdFor } from 'event-utils';
import { errorResponse, requestError, statusSummary } from 'http-response';
import { runWithCorrelationId, traceRequest } from 'logger';
import { logger } from './util/logger.js';
import { isConnection } from './util/callers.js';
import { inputsOf } from './util/inputs.js';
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
  const url = event.rawPath;
  const caller = event.requestContext.authorizer.lambda;
  const read = inputsOf(event);

  // The client-facing message when a route fails unexpectedly. Each route
  // keeps the message it has always had, since the frontend shows it.
  let failure = 'Internal server error';

  try {
    if (ROUTE.workspace.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to load workspace';
        const { path } = read('GET /workspaces/{workspaceId}');
        return await handleGetWorkspace(correlationId, personOf(caller), path.workspaceId);
      }
      if (method === 'PATCH') {
        failure = 'Failed to update workspace';
        const { path, body } = read('PATCH /workspaces/{workspaceId}');
        return await handleUpdateWorkspace(correlationId, personOf(caller), path.workspaceId, body);
      }
    }

    if (ROUTE.spools.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to list spools';
        const { path } = read('GET /workspaces/{workspaceId}/spools');
        return await handleListSpools(correlationId, path.workspaceId);
      }
      if (method === 'POST') {
        failure = 'Failed to create spool';
        const { path, body } = read('POST /workspaces/{workspaceId}/spools');
        return await handleCreateSpool(correlationId, personOf(caller), path.workspaceId, body);
      }
    }

    // Before the spool-by-id route: /usage is a sub-resource of a spool.
    if (ROUTE.spoolUsage.test(url) && method === 'GET') {
      failure = 'Failed to list usage events';
      const { path } = read('GET /workspaces/{workspaceId}/spools/{spoolId}/usage');
      return await handleListSpoolUsage(correlationId, path.workspaceId, path.spoolId);
    }

    if (ROUTE.spool.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to get spool';
        const { path } = read('GET /workspaces/{workspaceId}/spools/{spoolId}');
        return await handleGetSpool(correlationId, path.workspaceId, path.spoolId);
      }
      if (method === 'PATCH') {
        failure = 'Failed to update spool';
        const { path, body } = read('PATCH /workspaces/{workspaceId}/spools/{spoolId}');
        return await handleUpdateSpool(correlationId, personOf(caller), path.workspaceId, path.spoolId, body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to delete spool';
        const { path } = read('DELETE /workspaces/{workspaceId}/spools/{spoolId}');
        return await handleDeleteSpool(correlationId, path.workspaceId, path.spoolId);
      }
    }

    if (ROUTE.members.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to list members';
        const { path } = read('GET /workspaces/{workspaceId}/members');
        return await handleListMembers(correlationId, path.workspaceId);
      }
      if (method === 'POST') {
        failure = 'Failed to add member';
        const { path, body } = read('POST /workspaces/{workspaceId}/members');
        return await handleInviteMember(correlationId, path.workspaceId, body.email);
      }
    }

    if (ROUTE.memberRole.test(url) && method === 'PATCH') {
      failure = 'Failed to update role';
      const { path, body } = read('PATCH /workspaces/{workspaceId}/members/{userId}/role');
      return await handleUpdateMemberRole(correlationId, path.workspaceId, path.userId, body.role);
    }

    if (ROUTE.memberPermissions.test(url) && method === 'PATCH') {
      failure = 'Failed to update permissions';
      const { path, body } = read('PATCH /workspaces/{workspaceId}/members/{userId}/permissions');
      return await handleUpdateMemberPermissions(correlationId, path.workspaceId, path.userId, body.filamentPermissions);
    }

    if (ROUTE.member.test(url) && method === 'DELETE') {
      failure = 'Failed to remove member';
      const { path } = read('DELETE /workspaces/{workspaceId}/members/{userId}');
      return await handleRemoveMember(correlationId, path.workspaceId, path.userId);
    }

    if (ROUTE.printers.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to list printers';
        const { path } = read('GET /workspaces/{workspaceId}/printers');
        return await handleListPrinters(correlationId, caller, path.workspaceId);
      }
      if (method === 'POST') {
        failure = 'Failed to add printer';
        const { path, body } = read('POST /workspaces/{workspaceId}/printers');
        return await handleCreatePrinter(correlationId, path.workspaceId, body);
      }
    }

    if (ROUTE.printer.test(url)) {
      if (method === 'PATCH') {
        failure = 'Failed to update printer';
        const { path, body } = read('PATCH /workspaces/{workspaceId}/printers/{printerId}');
        return await handleUpdatePrinter(correlationId, path.workspaceId, path.printerId, body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to remove printer';
        const { path } = read('DELETE /workspaces/{workspaceId}/printers/{printerId}');
        return await handleDeletePrinter(correlationId, path.workspaceId, path.printerId);
      }
    }

    if (ROUTE.slot.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to load slot';
        const { path } = read('GET /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}');
        return await handleGetSlot(correlationId, path.workspaceId, path.printerId, path.slot);
      }
      if (method === 'PUT') {
        failure = 'Failed to load spool';
        const { path, body } = read('PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}');
        return await handleLoadSlot(correlationId, caller, path.workspaceId, path.printerId, path.slot, body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to unload spool';
        const { path, query } = read('DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}');
        return await handleUnloadSlot(correlationId, caller, path.workspaceId, path.printerId, path.slot, query.expectedSpoolId);
      }
    }

    if (ROUTE.prints.test(url) && method === 'POST') {
      failure = 'Failed to record print';
      const { path, body } = read('POST /workspaces/{workspaceId}/prints');
      return await handleRecordPrint(correlationId, caller, path.workspaceId, body);
    }

    if (ROUTE.waitingPrints.test(url) && method === 'GET') {
      failure = 'Failed to list prints that need a spool';
      const { path } = read('GET /workspaces/{workspaceId}/prints/needs-spool');
      return await handleListWaitingPrints(correlationId, path.workspaceId);
    }

    if (ROUTE.printSpool.test(url) && method === 'PUT') {
      failure = 'Failed to move print to a spool';
      const { path, body } = read('PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool');
      return await handleAssignSpool(correlationId, path.workspaceId, path.printId, path.slot, body);
    }

    if (ROUTE.connections.test(url)) {
      if (method === 'GET') {
        failure = 'Failed to list connections';
        const { path } = read('GET /workspaces/{workspaceId}/connections');
        return await handleListConnections(correlationId, path.workspaceId);
      }
      if (method === 'POST') {
        failure = 'Failed to add connection';
        const { path, body } = read('POST /workspaces/{workspaceId}/connections');
        return await handleCreateConnection(correlationId, personOf(caller), path.workspaceId, body);
      }
    }

    if (ROUTE.connection.test(url)) {
      if (method === 'PATCH') {
        failure = 'Failed to update connection';
        const { path, body } = read('PATCH /workspaces/{workspaceId}/connections/{connectionId}');
        return await handleUpdateConnection(correlationId, path.workspaceId, path.connectionId, body);
      }
      if (method === 'DELETE') {
        failure = 'Failed to disconnect';
        const { path } = read('DELETE /workspaces/{workspaceId}/connections/{connectionId}');
        return await handleDeleteConnection(correlationId, path.workspaceId, path.connectionId);
      }
    }

    if (ROUTE.connectionPrinters.test(url) && method === 'PUT') {
      failure = 'Failed to report printers';
      const { path, body } = read('PUT /workspaces/{workspaceId}/connections/{connectionId}/printers');
      return await handleReportPrinters(correlationId, path.workspaceId, path.connectionId, body);
    }

    // A known resource with an unsupported method is a 405; anything else a 404.
    if (KNOWN_PATHS.some((pattern) => pattern.test(url))) {
      logger.warning('Method not allowed', { method, path: url });
      return requestError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed', correlationId);
    }

    logger.warning('No route matched', { method, path: url });
    return requestError(404, 'NOT_FOUND', 'Not found', correlationId);
  } catch (err) {
    const response = errorResponse(err, failure, correlationId);
    const { statusCode } = response;
    if (statusCode >= 500) {
      logger.error('Workspace request failed', { method, path: url, error: (err as Error)?.message });
    } else {
      logger.warning('Workspace request rejected', { method, path: url, statusCode, reason: (err as Error)?.message });
    }
    return response;
  }
}
