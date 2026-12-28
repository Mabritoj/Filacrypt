export type NotificationKind = 'needs_spool' | 'low_stock' | 'check_print';

/** What makes a print worth checking. */
export type CheckReason = 'spool_changed' | 'other_material' | 'restarted';

interface AnyNotification {
  id: string;
  workspaceId: string;
  createdAt: string;
  /** Read by this person, or done. */
  read: boolean;
  /** It needs nobody any more: someone chose the spool. */
  done: boolean;
}

interface AboutPrint {
  printId: string;
  printName: string;
  printerName: string;
}

interface AboutSpool {
  spoolId: string;
  spoolName: string;
}

/** Something that needs attention. Names and weights are as they were at the time. */
export type Notification =
  | (AnyNotification & AboutPrint & { kind: 'needs_spool' })
  | (AnyNotification & AboutSpool & { kind: 'low_stock'; remainingWeightG: number })
  | (AnyNotification & AboutPrint & AboutSpool & { kind: 'check_print'; reasons: CheckReason[] });

/** Which kinds this person gets. */
export type NotificationSettings = Record<NotificationKind, boolean>;
