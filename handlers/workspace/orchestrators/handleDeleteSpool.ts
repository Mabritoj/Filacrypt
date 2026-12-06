import { SpoolService } from 'spool-service';
import { noContent, requestError } from '../response.js';
import type { Response } from '../types.js';

const spoolService = new SpoolService();

/** DELETE /workspaces/{workspaceId}/spools/{spoolId} */
export async function handleDeleteSpool(correlationId: string, workspaceId: string, spoolId: string): Promise<Response> {
  const deleted = await spoolService.deleteSpool(workspaceId, spoolId, correlationId);
  if (!deleted) return requestError(404, 'NOT_FOUND', 'Spool not found', correlationId);
  return noContent(correlationId);
}
