import type { UsageEvent, WaitingPart } from '../types';

/** Newest first, as the API returns them. */
export const mockWaitingPrints: WaitingPart[] = [
  {
    printId: 'print-hinge',
    slot: 3,
    printerId: 'printer-mmu',
    printerName: 'MK3.9',
    slotWord: 'slot',
    name: 'hinge.stl',
    outcome: 'finished',
    usedWeightG: 42,
    materialType: 'PETG',
    endedAt: '2026-07-05T10:00:00.000Z',
  },
];

/** A print's row in the history of the first mock spool. */
export const mockPrintEvent: UsageEvent = {
  id: 'print-bracket:2',
  spoolId: 'spool-galaxy-black',
  workspaceId: 'workspace-1',
  remainingWeightG: 678,
  usedWeightG: 42,
  printId: 'print-bracket',
  printJobName: 'bracket.stl',
  outcome: 'finished',
  durationMin: 130,
  printerId: 'printer-mmu',
  printerName: 'MK3.9',
  slotWord: 'slot',
  slot: 2,
  loggedBy: 'user-1',
  occurredAt: '2026-07-05T12:00:00.000Z',
};
