import type { UsageEvent } from '../types';

/** Oldest first, as the API returns them. The last one is where the spool is now. */
export const mockUsageEvents: UsageEvent[] = [
  {
    id: 'usage-galaxy-black-1',
    spoolId: 'spool-galaxy-black',
    workspaceId: 'workspace-1',
    remainingWeightG: 1000,
    loggedBy: 'user-1',
    occurredAt: '2025-11-20T12:00:00.000Z',
  },
  {
    id: 'usage-galaxy-black-2',
    spoolId: 'spool-galaxy-black',
    workspaceId: 'workspace-1',
    remainingWeightG: 700,
    usedWeightG: 300,
    loggedBy: 'user-1',
    occurredAt: '2026-06-28T12:00:00.000Z',
  },
  {
    id: 'usage-galaxy-black-3',
    spoolId: 'spool-galaxy-black',
    workspaceId: 'workspace-1',
    remainingWeightG: 762,
    usedWeightG: -62,
    loggedBy: 'user-1',
    occurredAt: '2026-07-02T12:00:00.000Z',
  },
  {
    id: 'usage-galaxy-black-4',
    spoolId: 'spool-galaxy-black',
    workspaceId: 'workspace-1',
    remainingWeightG: 720,
    usedWeightG: 42,
    loggedBy: 'user-1',
    occurredAt: '2026-07-04T12:00:00.000Z',
  },
];
