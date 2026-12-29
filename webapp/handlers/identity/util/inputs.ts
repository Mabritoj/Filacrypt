import { deleteAccountSchema } from 'account-service';
import { identifier, inputReader, z, type RouteInput } from 'input-validation';
import { notificationSettingsSchema, readNotificationsSchema } from 'notification-service';
import { preferencesSchema, setupSchema } from 'user-service';

/** What each route takes; `{}` for nothing. Who is asking comes from their token, never from the request. */
export const INPUTS = {
  'GET /me': {},
  'PATCH /me': { body: preferencesSchema },
  'DELETE /me': { body: deleteAccountSchema },
  'GET /me/deletion-impact': {},
  'GET /me/notifications': { query: z.strictObject({ workspaceId: identifier().optional() }) },
  'PATCH /me/notifications': { body: readNotificationsSchema },
  'GET /me/notification-settings': {},
  'PATCH /me/notification-settings': { body: notificationSettingsSchema },
  'POST /user/setup': { body: setupSchema },
} satisfies Record<string, RouteInput>;

export const inputsOf = inputReader({}, INPUTS);
