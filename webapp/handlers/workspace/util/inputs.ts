import { connectionSchema, connectionUpdateSchema, printerReportSchema } from 'connection-service';
import { identifier, inputReader, z, type RouteInput } from 'input-validation';
import { inviteSchema, permissionsSchema, roleSchema } from 'member-service';
import { assignmentSchema, printSchema } from 'print-service';
import { loadSchema, printerSchema, printerUpdateSchema, slotNumberSchema } from 'printer-service';
import { newSpoolSchema, spoolChangeSchema } from 'spool-service';
import { workspaceSettingsSchema } from 'workspace-service';

/** What each name in a path can hold. */
const PARAMS = {
  workspaceId: identifier(),
  spoolId: identifier(),
  userId: identifier(),
  printerId: identifier(),
  printId: identifier(),
  connectionId: identifier(),
  slot: slotNumberSchema,
};

/** What each route takes besides its path; `{}` for nothing. */
export const INPUTS = {
  'GET /workspaces/{workspaceId}': {},
  'PATCH /workspaces/{workspaceId}': { body: workspaceSettingsSchema },
  'GET /workspaces/{workspaceId}/spools': {},
  'POST /workspaces/{workspaceId}/spools': { body: newSpoolSchema },
  'GET /workspaces/{workspaceId}/spools/{spoolId}': {},
  'PATCH /workspaces/{workspaceId}/spools/{spoolId}': { body: spoolChangeSchema },
  'DELETE /workspaces/{workspaceId}/spools/{spoolId}': {},
  'GET /workspaces/{workspaceId}/spools/{spoolId}/usage': {},
  'GET /workspaces/{workspaceId}/members': {},
  'POST /workspaces/{workspaceId}/members': { body: inviteSchema },
  'PATCH /workspaces/{workspaceId}/members/{userId}/role': { body: roleSchema },
  'PATCH /workspaces/{workspaceId}/members/{userId}/permissions': { body: permissionsSchema },
  'DELETE /workspaces/{workspaceId}/members/{userId}': {},
  'GET /workspaces/{workspaceId}/printers': {},
  'POST /workspaces/{workspaceId}/printers': { body: printerSchema },
  'PATCH /workspaces/{workspaceId}/printers/{printerId}': { body: printerUpdateSchema },
  'DELETE /workspaces/{workspaceId}/printers/{printerId}': {},
  'GET /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}': {},
  'PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}': { body: loadSchema },
  'DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}': { query: z.strictObject({ expectedSpoolId: identifier().optional() }) },
  'POST /workspaces/{workspaceId}/prints': { body: printSchema },
  'GET /workspaces/{workspaceId}/prints/needs-spool': {},
  'PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool': { body: assignmentSchema },
  'GET /workspaces/{workspaceId}/connections': {},
  'POST /workspaces/{workspaceId}/connections': { body: connectionSchema },
  'PATCH /workspaces/{workspaceId}/connections/{connectionId}': { body: connectionUpdateSchema },
  'DELETE /workspaces/{workspaceId}/connections/{connectionId}': {},
  'PUT /workspaces/{workspaceId}/connections/{connectionId}/printers': { body: printerReportSchema },
} satisfies Record<string, RouteInput>;

export const inputsOf = inputReader(PARAMS, INPUTS);
