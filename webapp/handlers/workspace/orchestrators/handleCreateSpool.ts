import { SpoolService } from 'spool-service';
import { UsageService } from 'usage-service';
import { success } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Caller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const spoolService = new SpoolService();
const usageService = new UsageService();

/**
 * POST /workspaces/{workspaceId}/spools
 *
 * workspaceId comes from the path and addedBy from the authorizer, never from
 * the body. The starting weight opens the spool's history; as with an update,
 * failing to record it doesn't fail the request, since the spool is saved.
 */
export const handleCreateSpool = traceAsync(logger, 'orchestrator', 'handleCreateSpool', async (
  correlationId: string,
  caller: Caller,
  workspaceId: string,
  body: string | undefined,
): Promise<Response> => {
  const input = spoolService.toSpoolInput(parseJsonBody(body));
  const spool = await spoolService.createSpool(workspaceId, caller.userId, input);

  try {
    await usageService.recordWeight({
      workspaceId,
      spoolId: spool.id,
      remainingWeightG: spool.remainingWeightG,
      loggedBy: caller.userId,
    });
  } catch (err) {
    logger.error('Spool created but its starting weight was not added to its history', {
      workspaceId,
      spoolId: spool.id,
      error: (err as Error)?.message,
    });
  }

  await announce(workspaceId, { type: 'spool.changed', spoolIds: [spool.id] });
  return success(201, { spool }, correlationId);
});
