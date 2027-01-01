import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useNotifications, useReadNotifications } from '../api/notifications';
import type { Notification } from '../api/types';
import { usePreferences } from '../api/user';
import { useWorkspaceId } from '../hooks/useWorkspaceId';
import { cx } from '../utils/cx';
import { formatRelativeTime } from '../utils/format';
import { describeNotification } from '../utils/notificationText';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { ErrorMessage } from './ErrorMessage';
import { IconButton } from './IconButton';
import { BellIcon, GearIcon } from './icons';
import { LoadingSpool } from './LoadingSpool';
import { Popover } from './Popover';
import { Text } from './Text';
import { VisuallyHidden } from './VisuallyHidden';
import styles from './NotificationBell.module.css';

/** How many notifications are unread, and the list of them. */
export function NotificationBell() {
  const workspaceId = useWorkspaceId() ?? '';
  const { data, isLoadingError, refetch } = useNotifications(workspaceId);
  const read = useReadNotifications(workspaceId);
  const [open, setOpen] = useState(false);

  const { notifications = [], unreadCount = 0 } = data ?? {};
  const markRead = (unread: Notification[]) => {
    if (unread.length > 0) read.mutate(unread.map(({ id }) => id));
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label="Notifications"
      width={360}
      trigger={(triggerProps) => (
        <span className={styles.bell}>
          <IconButton
            {...triggerProps}
            label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            icon={<BellIcon size={18} />}
          />
          {unreadCount > 0 && (
            <span className={styles.count} aria-hidden="true">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </span>
      )}
    >
      <div className={styles.panel}>
        <div className={styles.header}>
          <Text variant="title" as="h2" className={styles.heading}>
            Notifications
          </Text>
          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => markRead(notifications.filter((notification) => !notification.read))}
            >
              Mark all as read
            </Button>
          )}
          <IconButton
            to="/account?tab=notifications"
            label="Notification settings"
            icon={<GearIcon size={16} />}
            onClick={() => setOpen(false)}
          />
        </div>

        {isLoadingError && (
          <div className={styles.error}>
            <ErrorMessage
              message="Your notifications didn't load."
              onRetry={() => void refetch()}
            />
          </div>
        )}
        {!data && !isLoadingError && (
          <div className={styles.loading}>
            <LoadingSpool message="Loading notifications…" size="sm" />
          </div>
        )}
        {data && notifications.length === 0 && (
          <EmptyState title="Nothing needs you" titleAs="p" className={styles.empty}>
            You&apos;ll hear about prints that need a spool or a check, and spools running low.
          </EmptyState>
        )}
        {notifications.length > 0 && (
          <ul className={styles.list}>
            {notifications.map((notification) => (
              <li key={notification.id}>
                <NotificationLink
                  notification={notification}
                  onOpen={() => {
                    setOpen(false);
                    if (!notification.read) markRead([notification]);
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Popover>
  );
}

interface NotificationLinkProps {
  notification: Notification;
  onOpen: () => void;
}

function NotificationLink({ notification, onOpen }: NotificationLinkProps) {
  const { weightUnit } = usePreferences();
  const { title, why, about, to } = describeNotification(notification, weightUnit);
  const { read, createdAt } = notification;

  return (
    <Link to={to} className={cx(styles.item, !read && styles.unread)} onClick={onOpen}>
      <span className={styles.title}>
        {!read && <VisuallyHidden>Unread: </VisuallyHidden>}
        {title}
      </span>
      {why && <Text variant="bodySm">{why}</Text>}
      <Text variant="meta">
        {about} · {formatRelativeTime(createdAt)}
      </Text>
    </Link>
  );
}
