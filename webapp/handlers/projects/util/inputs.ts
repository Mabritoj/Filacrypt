import { identifier, inputReader, type RouteInput } from 'input-validation';
import { fileChangeSchema, filamentChangeSchema, newFileSchema, projectSchema } from 'project-service';

/** What each name in a path can hold. */
const PARAMS = { workspaceId: identifier(), projectId: identifier(), fileId: identifier() };

/** What each route takes besides its path; `{}` for nothing. */
export const INPUTS = {
  'GET /workspaces/{workspaceId}/projects': {},
  'POST /workspaces/{workspaceId}/projects': { body: projectSchema },
  'GET /workspaces/{workspaceId}/projects/{projectId}': {},
  'PATCH /workspaces/{workspaceId}/projects/{projectId}': { body: projectSchema },
  'DELETE /workspaces/{workspaceId}/projects/{projectId}': {},
  'POST /workspaces/{workspaceId}/projects/{projectId}/files': { body: newFileSchema },
  'PATCH /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}': { body: fileChangeSchema },
  'DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}': {},
  'PUT /workspaces/{workspaceId}/projects/{projectId}/filament': { body: filamentChangeSchema },
} satisfies Record<string, RouteInput>;

export const inputsOf = inputReader(PARAMS, INPUTS);
