import { NotificationService } from 'notification-service';
import { noContent } from 'http-response';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const notificationService = new NotificationService();

/** PATCH /me/notifications -- body `{ readIds: [...] }`: marks these of the caller's own as read. */
export const handleReadNotifications = traceAsync(logger, 'orchestrator', 'handleReadNotifications', async (
  correlationId: string,
  userId: string,
  readIds: string[],
): Promise<Response> => {
  await notificationService.markRead(userId, readIds);
  return noContent(correlationId);
});
