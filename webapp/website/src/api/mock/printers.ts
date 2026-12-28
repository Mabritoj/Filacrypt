import type { Printer } from '../types';

const printer = { workspaceId: 'workspace-1', createdAt: '2026-01-01T00:00:00.000Z' };

/** Galaxy Black is in slot 2 of the MK3.9, and nothing in the CORE One. */
export const mockPrinters: Printer[] = [
  {
    ...printer,
    id: 'printer-mmu',
    name: 'MK3.9',
    slotCount: 5,
    slotWord: 'slot',
    slots: [
      {
        slot: 2,
        spoolId: 'spool-galaxy-black',
        loadedAt: '2026-07-04T09:00:00.000Z',
        loadedBy: 'user-1',
      },
    ],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    ...printer,
    id: 'printer-core',
    name: 'CORE One',
    slotCount: 1,
    slotWord: 'slot',
    slots: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];
