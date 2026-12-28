import { SpoolService } from 'spool-service';
import { UsageService } from 'usage-service';
import { success, requestError } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Caller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const spoolService = new SpoolService();
const usageService = new UsageService();

/**
 * PATCH /workspaces/{workspaceId}/spools/{spoolId}
 *
 * 1. Save the changes. The write is conditional and scoped to this workspace,
 *    so it doubles as the ownership check for the history written next. It is
 *    a 409 if a print changed the weight the caller started from.
 * 2. If the weight changed, add it to the spool's history. The spool is
 *    already saved at this point, so a failure here still answers 200 and is
 *    logged: the history misses a line, the weight is right.
 */
export const handleUpdateSpool = traceAsync(logger, 'orchestrator', 'handleUpdateSpool', async (
  correlationId: string,
  caller: Caller,
  workspaceId: string,
  spoolId: string,
  body: string | undefined,
): Promise<Response> => {
  const change = spoolService.toSpoolChange(parseJsonBody(body));
  const updated = await spoolService.updateSpool(workspaceId, spoolId, change);
  if (!updated) return requestError(404, 'NOT_FOUND', 'Spool not found', correlationId);

  const { spool, previous } = updated;
  if (spool.remainingWeightG !== previous.remainingWeightG) {
    try {
      await usageService.recordWeight({
        workspaceId,
        spoolId,
        remainingWeightG: spool.remainingWeightG,
        previousWeightG: previous.remainingWeightG,
        loggedBy: caller.userId,
      });
    } catch (err) {
      logger.error('Spool weight saved but not added to its history', {
        workspaceId,
        spoolId,
        error: (err as Error)?.message,
      });
    }
  }

  await announce(workspaceId, { type: 'spool.changed', spoolIds: [spoolId] });
  return success(200, { spool }, correlationId);
});
