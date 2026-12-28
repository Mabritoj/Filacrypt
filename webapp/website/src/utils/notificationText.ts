import type { CheckReason, Notification } from '../api/types';
import { formatWeight, type WeightUnit } from './units';

const REASON_TEXT: Record<CheckReason, string> = {
  spool_changed: 'The spool was changed during this print.',
  other_material: 'The printer reported another material.',
  restarted: 'The printer restarted during this print.',
};

export interface NotificationText {
  title: string;
  /** Why, when the title doesn't say it all. */
  why?: string;
  /** The printer or spool it's about, or how much is left. */
  about: string;
  /** Where to deal with it. */
  to: string;
}

/** What a notification says, and where it leads. */
export function describeNotification(
  notification: Notification,
  weightUnit: WeightUnit,
): NotificationText {
  switch (notification.kind) {
    case 'needs_spool':
      return {
        title: `${notification.printName} ${notification.done ? 'needed' : 'needs'} a spool`,
        about: notification.done ? 'Done' : notification.printerName,
        to: '/printers',
      };
    case 'low_stock':
      return {
        title: `${notification.spoolName} is running low`,
        about: `${formatWeight(notification.remainingWeightG, weightUnit)} left`,
        to: `/inventory/${notification.spoolId}`,
      };
    case 'check_print':
      return {
        title: `Check ${notification.printName}`,
        why: notification.reasons.map((reason) => REASON_TEXT[reason]).join(' '),
        about: notification.spoolName,
        to: `/inventory/${notification.spoolId}#history`,
      };
  }
}
