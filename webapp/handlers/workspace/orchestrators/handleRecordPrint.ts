import { PrinterService } from 'printer-service';
import { PrintService, type SlotUse } from 'print-service';
import { SpoolService } from 'spool-service';
import { success } from 'http-response';
import { httpError } from 'domain-errors';
import { parseJsonBody } from 'event-utils';
import type { Caller, Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const printerService = new PrinterService();
const printService = new PrintService();
const spoolService = new SpoolService();

/**
 * POST /workspaces/{workspaceId}/prints
 *
 * 1. A print that was recorded before is answered as it is (200), also once
 *    its printer is gone. Sending one twice is always safe.
 * 2. Find the spools: the one with the tag the printer read, else what was in
 *    the slot when the print started. Not what is there now, since a report
 *    can be hours late.
 * 3. Save the print and take what it used off those spools (201).
 */
export const handleRecordPrint = traceAsync(logger, 'orchestrator', 'handleRecordPrint', async (
  correlationId: string,
  caller: Caller,
  workspaceId: string,
  body: string | undefined,
): Promise<Response> => {
  const input = printService.toPrintInput(parseJsonBody(body));
  const [recorded, printer] = await Promise.all([
    printService.getPrint(workspaceId, input.printId),
    printerService.getPrinter(workspaceId, input.printerId),
  ]);
  if (recorded) return success(200, { print: recorded }, correlationId);
  if (!printer) throw httpError(404, 'NOT_FOUND', 'Printer not found');

  const tagged = await spoolService.findByTags(workspaceId, input.used.flatMap(({ tagInstanceUuid }) => tagInstanceUuid ?? []));
  const spoolsFor = async ({ slot, spoolId, tagInstanceUuid }: SlotUse): Promise<string[]> => {
    if (spoolId) return [];
    const byTag = tagInstanceUuid && tagged.get(tagInstanceUuid);
    if (byTag) return [byTag.id];
    return printerService.spoolsInSlot(workspaceId, printer.id, slot, input.startedAt ?? input.endedAt, input.endedAt);
  };
  const spoolsInSlots = new Map(await Promise.all(input.used.map(async (use) => [use.slot, await spoolsFor(use)] as const)));

  const { print, isNew } = await printService.recordPrint(workspaceId, input, printer, spoolsInSlots, caller.userId);
  return success(isNew ? 201 : 200, { print }, correlationId);
});
