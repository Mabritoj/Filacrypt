import { UserService } from 'user-service';
import { success, requestError } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import type { Response } from '../types.js';
import { traceAsync } from 'logger';
import { logger } from '../util/logger.js';

const userService = new UserService();

/** PATCH /me -- body `{ preferences: { ... } }`. */
export const handleUpdatePreferences = traceAsync(logger, 'orchestrator', 'handleUpdatePreferences', async (
  correlationId: string,
  userId: string,
  body: string | undefined,
): Promise<Response> => {
  const updates = userService.toPreferenceUpdates(parseJsonBody(body));
  const user = await userService.updatePreferences(userId, updates);
  if (!user) return requestError(404, 'NOT_FOUND', 'User not found', correlationId);
  return success(200, { user }, correlationId);
});
