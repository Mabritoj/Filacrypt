import { SpoolService } from 'spool-service';
import { success } from '../response.js';
import type { Response } from '../types.js';

const spoolService = new SpoolService();

/** GET /workspaces/{workspaceId}/spools */
export async function handleListSpools(correlationId: string, workspaceId: string): Promise<Response> {
  const spools = await spoolService.listSpools(workspaceId);
  return success(200, { spools }, correlationId);
}
