import type { Notification, NotificationSettings } from '../types';

/** One of each kind, newest first, as the API returns them. The last one is dealt with. */
export const mockNotifications: Notification[] = [
  {
    id: 'n-check',
    kind: 'check_print',
    workspaceId: 'ws-1',
    createdAt: '2026-07-05T12:00:00.000Z',
    printId: 'print-bracket',
    printName: 'bracket.stl',
    printerName: 'MK3.9',
    spoolId: 'spool-galaxy-black',
    spoolName: 'Galaxy Black',
    reasons: ['other_material', 'restarted'],
    read: false,
    done: false,
  },
  {
    id: 'n-low',
    kind: 'low_stock',
    workspaceId: 'ws-1',
    createdAt: '2026-07-05T11:00:00.000Z',
    spoolId: 'spool-galaxy-black',
    spoolName: 'Galaxy Black',
    remainingWeightG: 150,
    read: false,
    done: false,
  },
  {
    id: 'n-needs',
    kind: 'needs_spool',
    workspaceId: 'ws-1',
    createdAt: '2026-07-05T10:00:00.000Z',
    printId: 'print-hinge',
    printName: 'hinge.stl',
    printerName: 'MK3.9',
    read: true,
    done: true,
  },
];

export const mockNotificationSettings: NotificationSettings = {
  needs_spool: true,
  low_stock: true,
  check_print: true,
};
