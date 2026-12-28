import { LiveUpdateService } from 'live-update-service';
import { hasFilamentPermission, MemberService } from 'member-service';
import {
  AUDIENCE,
  needsSpool,
  needsSpoolId,
  notificationsForLowStock,
  notificationsForPrint,
  NotificationService,
  type NewNotification,
} from 'notification-service';
import type { Print, SpoolChange } from 'print-service';
import { WorkspaceService } from 'workspace-service';
import { logger } from './logger.js';

const liveUpdateService = new LiveUpdateService();
const memberService = new MemberService();
const notificationService = new NotificationService();
const workspaceService = new WorkspaceService();

interface News {
  create?: NewNotification[];
  /** IDs of notifications that nobody has to deal with any more. */
  finish?: string[];
}

/** Tells the members it's for, and their open pages. The print is already saved, so nothing here fails the request. */
async function notify(workspaceId: string, whatsNew: () => Promise<News> | News): Promise<void> {
  try {
    const { create = [], finish = [] } = await whatsNew();
    if (create.length + finish.length === 0) return;
    const members = await memberService.listMemberRecords(workspaceId);
    const changed = await Promise.all([
      ...create.map((notification) => {
        const audience = members.filter((member) => hasFilamentPermission(member, AUDIENCE[notification.kind]));
        return notificationService.create(notification, audience.map(({ userId }) => userId));
      }),
      ...finish.map((id) => notificationService.finish(id, workspaceId, members.map(({ userId }) => userId))),
    ]);
    const userIds = [...new Set(changed.flat())];
    if (userIds.length > 0) await liveUpdateService.tell(userIds, workspaceId, { type: 'notification.changed' });
  } catch (err) {
    logger.error('Print saved but its notifications were not', { workspaceId, error: (err as Error)?.message });
  }
}

/** For each spool a print took below the workspace's threshold. */
async function lowStock(workspaceId: string, changes: SpoolChange[], createdAt: string): Promise<NewNotification[]> {
  if (changes.length === 0) return [];
  const workspace = await workspaceService.getWorkspace(workspaceId);
  return workspace ? notificationsForLowStock(workspaceId, changes, workspace.lowStockThresholdG, createdAt) : [];
}

/** After a print was recorded for the first time. */
export const notifyAboutPrint = (workspaceId: string, print: Print, changes: SpoolChange[]) =>
  notify(workspaceId, async () => ({
    create: [...notificationsForPrint(print, changes), ...(await lowStock(workspaceId, changes, print.recordedAt))],
  }));

/** After someone chose a spool for a print. */
export const notifySpoolChosen = (workspaceId: string, print: Print, changes: SpoolChange[]) =>
  notify(workspaceId, async () => ({
    create: await lowStock(workspaceId, changes, new Date().toISOString()),
    finish: needsSpool(print) ? [] : [needsSpoolId(print)],
  }));

/** After these prints stopped waiting for a spool, because their printer was left out. */
export const notifyNoSpoolNeeded = (workspaceId: string, prints: Pick<Print, 'id' | 'recordedAt'>[]) =>
  notify(workspaceId, () => ({ finish: prints.map(needsSpoolId) }));
