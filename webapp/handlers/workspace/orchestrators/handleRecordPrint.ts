import { ConnectionService } from 'connection-service';
import { needsSpool } from 'notification-service';
import { PrinterService } from 'printer-service';
import { PrintService, type PrintedOn, type SlotUse } from 'print-service';
import { SpoolService } from 'spool-service';
import { success } from 'http-response';
import { httpError } from 'domain-errors';
import { parseJsonBody } from 'event-utils';
import type { AnyCaller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { actorId, isConnection, unmatchedPrinterId } from '../util/callers.js';
import { announce } from '../util/announce.js';
import { notifyAboutPrint } from '../util/notify.js';
import { logger } from '../util/logger.js';

const connectionService = new ConnectionService();
const printerService = new PrinterService();
const printService = new PrintService();
const spoolService = new SpoolService();

/** The printer a print ran on, or null if its prints are ignored. */
async function printedOn(caller: AnyCaller, workspaceId: string, printerId: string): Promise<PrintedOn | null> {
  if (!isConnection(caller)) {
    const printer = await printerService.getPrinter(workspaceId, printerId);
    if (!printer) throw httpError(404, 'NOT_FOUND', 'Printer not found');
    return printer;
  }
  const match = await connectionService.matchPrinter(workspaceId, caller.connectionId, printerId);
  if (match.status === 'waiting') return { ...match, id: unmatchedPrinterId(caller.connectionId, match.id) };
  // Removing a printer leaves it out, also for prints from before.
  return match.status === 'matched' ? printerService.getPrinter(workspaceId, match.printerId) : null;
}

/**
 * POST /workspaces/{workspaceId}/prints
 *
 * 1. A print that was recorded before is answered as it is (200), also once
 *    its printer is gone. Sending one twice is always safe.
 * 2. Find the printer. A connection uses its own ID for it: a printer nobody
 *    has matched yet is used as reported, and one that was left out or removed
 *    is ignored (200, no print), so the connection stops sending it.
 * 3. Find the spools: the one with the tag the printer read, else what was in
 *    the slot when the print started. Not what is there now, since a report
 *    can be hours late.
 * 4. Save the print and take what it used off those spools (201), and tell the
 *    workspace once, however many spools it used. If it needs someone, they are
 *    notified.
 */
export const handleRecordPrint = traceAsync(logger, 'orchestrator', 'handleRecordPrint', async (
  correlationId: string,
  caller: AnyCaller,
  workspaceId: string,
  body: string | undefined,
): Promise<Response> => {
  const input = printService.toPrintInput(parseJsonBody(body));
  const recorded = await printService.getPrint(workspaceId, input.printId);
  if (recorded) return success(200, { print: recorded }, correlationId);

  const printer = await printedOn(caller, workspaceId, input.printerId);
  if (!printer) return success(200, { print: null }, correlationId);

  const tagged = await spoolService.findByTags(workspaceId, input.used.flatMap(({ tagInstanceUuid }) => tagInstanceUuid ?? []));
  const spoolsFor = async ({ slot, spoolId, tagInstanceUuid }: SlotUse): Promise<string[]> => {
    if (spoolId) return [];
    const byTag = tagInstanceUuid && tagged.get(tagInstanceUuid);
    if (byTag) return [byTag.id];
    return printerService.spoolsInSlot(workspaceId, printer.id, slot, input.startedAt ?? input.endedAt, input.endedAt);
  };
  const spoolsInSlots = new Map(await Promise.all(input.used.map(async (use) => [use.slot, await spoolsFor(use)] as const)));

  const connectionName = isConnection(caller) ? caller.connectionName : undefined;
  const { print, isNew, changes } = await printService.recordPrint(workspaceId, input, printer, spoolsInSlots, actorId(caller), connectionName);
  if (isNew) {
    await Promise.all([
      announce(workspaceId, {
        type: 'print.changed',
        spoolIds: changes.map(({ spoolId }) => spoolId),
        waitingChanged: needsSpool(print),
      }),
      notifyAboutPrint(workspaceId, print, changes),
    ]);
  }
  return success(isNew ? 201 : 200, { print }, correlationId);
});
