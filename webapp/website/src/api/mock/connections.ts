import type { Connection } from '../types';

export const mockConnections: Connection[] = [
  {
    id: 'connection-1',
    workspaceId: 'workspace-1',
    name: 'Prusa Connect',
    createdBy: 'user-1',
    createdAt: '2026-07-01T09:00:00.000Z',
    lastUsedAt: '2026-07-05T12:00:00.000Z',
    printers: [
      {
        id: 'theirs-mk39',
        name: 'Shed MK3.9',
        slotCount: 5,
        slotWord: 'slot',
        status: 'matched',
        printerId: 'printer-mmu',
      },
      {
        id: 'theirs-core',
        name: 'CORE One',
        slotCount: 1,
        slotWord: 'slot',
        status: 'waiting',
      },
    ],
  },
];
