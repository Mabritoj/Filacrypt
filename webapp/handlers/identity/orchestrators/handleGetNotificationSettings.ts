import { NotificationService } from 'notification-service';
import { success } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const notificationService = new NotificationService();

/** GET /me/notification-settings -- which kinds of notification the caller gets. */
export const handleGetNotificationSettings = traceAsync(logger, 'orchestrator', 'handleGetNotificationSettings', async (
  correlationId: string,
  userId: string,
): Promise<Response> => {
  return success(200, { settings: await notificationService.getSettings(userId) }, correlationId);
});
