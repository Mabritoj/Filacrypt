import { SpoolService } from 'spool-service';
import { PrinterService } from 'printer-service';
import { UsageService } from 'usage-service';
import { noContent, requestError } from 'http-response';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';

const spoolService = new SpoolService();
const printerService = new PrinterService();
const usageService = new UsageService();

/**
 * DELETE /workspaces/{workspaceId}/spools/{spoolId}
 *
 * 1. Delete the spool. The delete is conditional and scoped to this
 *    workspace, so it doubles as the ownership check: usage events are keyed
 *    by spool alone, and must never be deleted for another workspace's spool.
 *    A spool that is in a printer is refused, so unload it and try once more.
 * 2. Delete its usage events, which live outside the workspace partition.
 *    The spool is already gone at this point, so a failure here still answers
 *    204 and is logged for cleanup (the events are unreachable, not wrong).
 */
export const handleDeleteSpool = traceAsync(logger, 'orchestrator', 'handleDeleteSpool', async (correlationId: string, workspaceId: string, spoolId: string): Promise<Response> => {
  let result = await spoolService.deleteSpool(workspaceId, spoolId);
  const wasLoaded = result === 'loaded';
  if (wasLoaded) {
    await printerService.unloadSpool(workspaceId, spoolId);
    result = await spoolService.deleteSpool(workspaceId, spoolId);
  }
  if (result === 'loaded') {
    return requestError(409, 'SLOT_CHANGED', 'This spool was just loaded into a printer. Try again.', correlationId);
  }
  if (result === 'missing') return requestError(404, 'NOT_FOUND', 'Spool not found', correlationId);

  try {
    await usageService.deleteForSpool(spoolId);
  } catch (err) {
    logger.error('Spool deleted but its usage events were not -- manual cleanup needed', {
      workspaceId,
      spoolId,
      error: (err as Error)?.message,
    });
  }

  await announce(workspaceId, { type: wasLoaded ? 'printer.changed' : 'spool.changed', spoolIds: [spoolId] });
  return noContent(correlationId);
});
