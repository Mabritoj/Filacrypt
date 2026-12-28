import { useState } from 'react';
import { useNotifications } from '../api/notifications';
import { usePreferences } from '../api/user';
import { useWorkspaceId } from '../hooks/useWorkspaceId';
import { describeNotification } from '../utils/notificationText';
import { VisuallyHidden } from './VisuallyHidden';

/**
 * Tells screen readers about a notification that arrives while the page is
 * open. It stays put between pages, so none is told twice, and what was
 * already there on arrival isn't told at all.
 */
export function NotificationAnnouncer() {
  const { data } = useNotifications(useWorkspaceId() ?? '');
  const { weightUnit } = usePreferences();
  const [heard, setHeard] = useState(data);
  const [news, setNews] = useState<{ id: string; text: string }>();

  if (data && data !== heard) {
    setHeard(data);
    const known = new Set((heard ?? data).notifications.map(({ id }) => id));
    const arrived = data.notifications.filter(({ id, read }) => !read && !known.has(id));
    if (arrived.length > 0) {
      const text =
        arrived.length === 1
          ? `New notification: ${describeNotification(arrived[0], weightUnit).title}`
          : `${arrived.length} new notifications`;
      setNews({ id: arrived[0].id, text });
    }
  }

  return (
    <VisuallyHidden role="status">
      {/* Keyed, so the same words about another print are said again. */}
      {news && <span key={news.id}>{news.text}</span>}
    </VisuallyHidden>
  );
}
