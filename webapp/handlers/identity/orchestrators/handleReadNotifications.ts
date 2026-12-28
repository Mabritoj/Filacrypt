import { NotificationService } from 'notification-service';
import { noContent } from 'http-response';
import { parseJsonBody } from 'event-utils';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const notificationService = new NotificationService();

/** PATCH /me/notifications -- body `{ readIds: [...] }`: marks these of the caller's own as read. */
export const handleReadNotifications = traceAsync(logger, 'orchestrator', 'handleReadNotifications', async (
  correlationId: string,
  userId: string,
  body: string | undefined,
): Promise<Response> => {
  await notificationService.markRead(userId, notificationService.toReadIds(parseJsonBody(body)));
  return noContent(correlationId);
});
