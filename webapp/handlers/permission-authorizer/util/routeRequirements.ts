import type { FilamentPermissions } from 'member-service';

export type RouteRequirement =
  | (PeopleRequirement & {
      /** Whether a connection's key is good for it too. Not unless a route says so. */
      connections?: true;
    })
  /** The connection in the path, and nobody else. */
  | { kind: 'connectionItself' };

type PeopleRequirement =
  | { kind: 'member' }
  | { kind: 'ownerOrAdmin' }
  | { kind: 'ownerOnly' }
  | { kind: 'filament'; action: keyof FilamentPermissions }
  | { kind: 'removeMember' };

/**
 * Keyed by the exact HTTP API routeKey ("{METHOD} {path-with-braces}", e.g.
 * "GET /workspaces/{workspaceId}"). Add an entry in the same commit as the
 * template.yaml route and the handler that serves it; __tests__/infrastructure.test.ts
 * fails until the two match. An unknown routeKey is denied.
 */
export const ROUTE_REQUIREMENTS: Record<string, RouteRequirement> = {
  'GET /workspaces/{workspaceId}': { kind: 'member' },
  'PATCH /workspaces/{workspaceId}': { kind: 'ownerOrAdmin' },
  'GET /workspaces/{workspaceId}/spools': { kind: 'filament', action: 'read' },
  'POST /workspaces/{workspaceId}/spools': { kind: 'filament', action: 'create' },
  'GET /workspaces/{workspaceId}/spools/{spoolId}': { kind: 'filament', action: 'read' },
  'PATCH /workspaces/{workspaceId}/spools/{spoolId}': { kind: 'filament', action: 'update' },
  'DELETE /workspaces/{workspaceId}/spools/{spoolId}': { kind: 'filament', action: 'delete' },
  'GET /workspaces/{workspaceId}/spools/{spoolId}/usage': { kind: 'filament', action: 'read' },
  'GET /workspaces/{workspaceId}/members': { kind: 'member' },
  'POST /workspaces/{workspaceId}/members': { kind: 'ownerOrAdmin' },
  'PATCH /workspaces/{workspaceId}/members/{userId}/role': { kind: 'ownerOnly' },
  'PATCH /workspaces/{workspaceId}/members/{userId}/permissions': { kind: 'ownerOrAdmin' },
  'DELETE /workspaces/{workspaceId}/members/{userId}': { kind: 'removeMember' },
  'GET /workspaces/{workspaceId}/printers': { kind: 'filament', action: 'read', connections: true },
  'POST /workspaces/{workspaceId}/printers': { kind: 'ownerOrAdmin' },
  'PATCH /workspaces/{workspaceId}/printers/{printerId}': { kind: 'ownerOrAdmin' },
  'DELETE /workspaces/{workspaceId}/printers/{printerId}': { kind: 'ownerOrAdmin' },
  'GET /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}': { kind: 'filament', action: 'read' },
  'PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}': { kind: 'filament', action: 'update', connections: true },
  'DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}': { kind: 'filament', action: 'update', connections: true },
  'POST /workspaces/{workspaceId}/prints': { kind: 'filament', action: 'update', connections: true },
  'GET /workspaces/{workspaceId}/prints/needs-spool': { kind: 'filament', action: 'read' },
  'PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool': { kind: 'filament', action: 'update' },
  'GET /workspaces/{workspaceId}/projects': { kind: 'filament', action: 'read' },
  'POST /workspaces/{workspaceId}/projects': { kind: 'filament', action: 'update' },
  'GET /workspaces/{workspaceId}/projects/{projectId}': { kind: 'filament', action: 'read' },
  'PATCH /workspaces/{workspaceId}/projects/{projectId}': { kind: 'filament', action: 'update' },
  'DELETE /workspaces/{workspaceId}/projects/{projectId}': { kind: 'filament', action: 'update' },
  'POST /workspaces/{workspaceId}/projects/{projectId}/files': { kind: 'filament', action: 'update' },
  'PATCH /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}': { kind: 'filament', action: 'update' },
  'DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}': { kind: 'filament', action: 'update' },
  'GET /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model': { kind: 'filament', action: 'read' },
  'POST /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model': { kind: 'filament', action: 'update' },
  'PUT /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model': { kind: 'filament', action: 'update' },
  'PUT /workspaces/{workspaceId}/projects/{projectId}/filament': { kind: 'filament', action: 'update' },
  'GET /workspaces/{workspaceId}/connections': { kind: 'ownerOrAdmin' },
  'POST /workspaces/{workspaceId}/connections': { kind: 'ownerOrAdmin' },
  'PATCH /workspaces/{workspaceId}/connections/{connectionId}': { kind: 'ownerOrAdmin' },
  'DELETE /workspaces/{workspaceId}/connections/{connectionId}': { kind: 'ownerOrAdmin' },
  'PUT /workspaces/{workspaceId}/connections/{connectionId}/printers': { kind: 'connectionItself' },
};
