import { MemberService } from 'member-service';
import { success } from '../response.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const memberService = new MemberService();

/** GET /workspaces/{workspaceId}/members */
export const handleListMembers = traceAsync(logger, 'orchestrator', 'handleListMembers', async (correlationId: string, workspaceId: string): Promise<Response> => {
  const members = await memberService.listMembers(workspaceId);
  return success(200, { members }, correlationId);
});
