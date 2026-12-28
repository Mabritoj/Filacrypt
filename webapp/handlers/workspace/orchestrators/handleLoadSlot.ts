import { ConnectionService } from 'connection-service';
import { PrinterService } from 'printer-service';
import { SpoolService } from 'spool-service';
import { success } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { AnyCaller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { actorId, isConnection } from '../util/callers.js';
import { announce } from '../util/announce.js';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();
const printerService = new PrinterService();
const spoolService = new SpoolService();

async function spoolWithTag(workspaceId: string, tagInstanceUuid: string): Promise<string | undefined> {
  return (await spoolService.findByTags(workspaceId, [tagInstanceUuid])).get(tagInstanceUuid)?.id;
}

/**
 * PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}
 *
 * With a tag, it is the one spool that has it. If none has, or several do, the
 * slot is emptied: its next print then asks for a spool instead of being
 * charged to the one that was there before. A connection uses its own ID for
 * the printer, and nothing happens for one that isn't matched.
 */
export const handleLoadSlot = traceAsync(logger, 'orchestrator', 'handleLoadSlot', async (
  correlationId: string,
  caller: AnyCaller,
  workspaceId: string,
  printerId: string,
  slot: string,
  body: string | undefined,
): Promise<Response> => {
  const slotNumber = printerService.toSlotNumber(slot);
  const input = printerService.toLoadInput(parseJsonBody(body));

  let target = printerId;
  if (isConnection(caller)) {
    const match = await connectionService.matchPrinter(workspaceId, caller.connectionId, printerId);
    const printer = match.status === 'matched' && (await printerService.getPrinter(workspaceId, match.printerId));
    if (!printer) return success(200, { loaded: null }, correlationId);
    target = printer.id;
  }

  const { loaded, movedSpoolIds } =
    'spoolId' in input
      ? await printerService.loadSpool(workspaceId, target, slotNumber, input, actorId(caller))
      : await printerService.loadByTag(workspaceId, target, slotNumber, input.tagInstanceUuid, await spoolWithTag(workspaceId, input.tagInstanceUuid), actorId(caller));
  // A printer may read the same tag over and over.
  if (movedSpoolIds.length > 0) await announce(workspaceId, { type: 'printer.changed', spoolIds: movedSpoolIds });
  return success(200, { loaded }, correlationId);
});
