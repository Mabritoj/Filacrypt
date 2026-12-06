import { SpoolService } from 'spool-service';
import { success, requestError } from '../response.js';
import type { Response } from '../types.js';

const spoolService = new SpoolService();

/** GET /workspaces/{workspaceId}/spools/{spoolId} */
export async function handleGetSpool(correlationId: string, workspaceId: string, spoolId: string): Promise<Response> {
  const spool = await spoolService.getSpool(workspaceId, spoolId);
  if (!spool) return requestError(404, 'NOT_FOUND', 'Spool not found', correlationId);
  return success(200, { spool }, correlationId);
}
