import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from './client';
import { queryKeys, refetchOnReturn } from './queryKeys';
import type { Notification, NotificationKind, NotificationSettings } from './types';

interface NotificationList {
  notifications: Notification[];
  /** Newest first, at most 100; this counts the unread ones among them. */
  unreadCount: number;
}

/** What this person was told about the workspace, newest first. */
export function useNotifications(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.notifications(workspaceId),
    queryFn: () =>
      apiRequest<NotificationList>(
        `/me/notifications?workspaceId=${encodeURIComponent(workspaceId)}`,
        'fetch notifications',
      ),
    ...refetchOnReturn,
    enabled: !!workspaceId,
  });
}

/** Marks notifications as read, by ID. It shows right away. */
export function useReadNotifications(workspaceId: string) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.notifications(workspaceId);
  return useMutation({
    mutationFn: (readIds: string[]) =>
      apiRequest<void>('/me/notifications', 'mark notifications as read', {
        method: 'PATCH',
        body: { readIds },
      }),
    onMutate: async (readIds) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<NotificationList>(queryKey, (current) => {
        if (!current) return current;
        const notifications = current.notifications.map((notification) =>
          readIds.includes(notification.id) ? { ...notification, read: true } : notification,
        );
        return { notifications, unreadCount: notifications.filter(({ read }) => !read).length };
      });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}

/** Which kinds of notification this person gets. */
export function useNotificationSettings() {
  return useQuery({
    queryKey: queryKeys.notificationSettings,
    queryFn: async () => {
      const { settings } = await apiRequest<{ settings: NotificationSettings }>(
        '/me/notification-settings',
        'fetch notification settings',
      );
      return settings;
    },
    ...refetchOnReturn,
  });
}

/** Turns one kind on or off. It shows right away, and goes back if it can't be saved. */
export function useUpdateNotificationSetting() {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.notificationSettings;
  const show = (kind: NotificationKind, on: boolean) =>
    queryClient.setQueryData<NotificationSettings>(
      queryKey,
      (current) => current && { ...current, [kind]: on },
    );
  return useMutation({
    mutationFn: ({ kind, on }: { kind: NotificationKind; on: boolean }) =>
      apiRequest<unknown>('/me/notification-settings', 'save notification settings', {
        method: 'PATCH',
        body: { [kind]: on },
      }),
    // One after the other, so the last flip of a switch is the one that stays.
    scope: { id: 'notificationSettings' },
    onMutate: async ({ kind, on }) => {
      await queryClient.cancelQueries({ queryKey });
      show(kind, on);
    },
    onError: (_error, { kind, on }) => show(kind, !on),
  });
}
