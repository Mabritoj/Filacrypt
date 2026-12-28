import { NotificationService } from 'notification-service';
import { success } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const notificationService = new NotificationService();

/** PATCH /me/notification-settings -- body `{ low_stock: false }`: turns kinds on or off for the caller. */
export const handleUpdateNotificationSettings = traceAsync(logger, 'orchestrator', 'handleUpdateNotificationSettings', async (
  correlationId: string,
  userId: string,
  body: string | undefined,
): Promise<Response> => {
  const updates = notificationService.toSettingsUpdate(parseJsonBody(body));
  return success(200, { settings: await notificationService.updateSettings(userId, updates) }, correlationId);
});
