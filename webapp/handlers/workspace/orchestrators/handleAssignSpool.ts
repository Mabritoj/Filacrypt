import { PrintService, type AssignmentInput } from 'print-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { announce } from '../util/announce.js';
import { notifySpoolChosen } from '../util/notify.js';
import { logger } from '../util/logger.js';

const printService = new PrintService();

/** PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool */
export const handleAssignSpool = traceAsync(logger, 'orchestrator', 'handleAssignSpool', async (
  correlationId: string,
  workspaceId: string,
  printId: string,
  slot: number,
  input: AssignmentInput,
): Promise<Response> => {
  const { print, changes } = await printService.assignSpool(workspaceId, printId, slot, input);
  await Promise.all([
    announce(workspaceId, {
      type: 'print.changed',
      spoolIds: [input.spoolId, ...(input.fromSpoolId ? [input.fromSpoolId] : [])],
      waitingChanged: !input.fromSpoolId,
    }),
    notifySpoolChosen(workspaceId, print, changes),
  ]);
  return success(200, { print }, correlationId);
});
