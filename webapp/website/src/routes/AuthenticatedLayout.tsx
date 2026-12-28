import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { LiveUpdates } from '../components/LiveUpdates';
import { NotificationAnnouncer } from '../components/NotificationAnnouncer';
import { RequireProfile } from '../components/RequireProfile';
import { ChatWidget } from '../features/chat/ChatWidget';
import { preloadInventoryPages } from './pages';

/**
 * Layout route for every signed-in page with a profile. React Router keeps this
 * element mounted and swaps only the Outlet, so ChatWidget survives navigation
 * and keeps its conversation. Wrapping each page in its own RequireProfile
 * instead -- how these routes used to be declared -- would remount the widget
 * on every navigation and drop the history.
 */
export function AuthenticatedLayout() {
  // Download them while the profile loads, not after it.
  useEffect(preloadInventoryPages, []);

  return (
    <RequireProfile>
      <LiveUpdates />
      <NotificationAnnouncer />
      <Outlet />
      <ChatWidget />
    </RequireProfile>
  );
}
