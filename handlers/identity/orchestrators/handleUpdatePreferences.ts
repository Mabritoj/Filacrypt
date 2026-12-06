import { UserService } from 'user-service';
import { success, requestError } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import type { Response } from '../types.js';

const userService = new UserService();

/** PATCH /me -- body `{ preferences: { ... } }`. */
export async function handleUpdatePreferences(
  correlationId: string,
  userId: string,
  body: string | undefined,
): Promise<Response> {
  const updates = userService.toPreferenceUpdates(parseJsonBody(body));
  const user = await userService.updatePreferences(userId, updates, correlationId);
  if (!user) return requestError(404, 'NOT_FOUND', 'User not found', correlationId);
  return success(200, { user }, correlationId);
}
