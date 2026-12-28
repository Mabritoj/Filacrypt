import { NotificationService } from 'notification-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const notificationService = new NotificationService();

/** GET /me/notifications?workspaceId= -- the caller's own, newest first; of one workspace if it's named. */
export const handleListNotifications = traceAsync(logger, 'orchestrator', 'handleListNotifications', async (
  correlationId: string,
  userId: string,
  workspaceId: string | undefined,
): Promise<Response> => {
  return success(200, await notificationService.list(userId, workspaceId), correlationId);
});
