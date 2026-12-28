import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { mockNotifications } from '../api/mock/notifications';
import { mockUser } from '../api/mock/user';
import type { Notification } from '../api/types';
import { rememberOwnRequest } from '../api/ownRequests';
import { startLiveServer } from '../test/liveServer';
import { server } from '../test/msw/server';
import { LiveUpdates } from './LiveUpdates';
import { NotificationAnnouncer } from './NotificationAnnouncer';

const API = import.meta.env.VITE_API_URL;

async function open(stored: Notification[]) {
  const live = startLiveServer();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let list = stored;
  let reads = 0;
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] })),
    http.get(`${API}/me/notifications`, () => {
      reads += 1;
      return HttpResponse.json({ notifications: list, unreadCount: 0 });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LiveUpdates />
      <NotificationAnnouncer />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(live.connections.length).toBeGreaterThan(0));
  await waitFor(() => expect(reads).toBe(1));
  await act(() => vi.advanceTimersByTimeAsync(300));

  return async (next: Notification[], requestId = 'someone-else') => {
    list = next;
    live.tell({ type: 'notification.changed', workspaceId: 'ws-1', requestId });
    await act(() => vi.advanceTimersByTimeAsync(2_500));
  };
}

const [check, low, done] = mockNotifications;

it('says what arrives while the page is open, but not what was there already', async () => {
  const arrive = await open([low, done]);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();

  await arrive([check, low, done]);
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('New notification: Check bracket.stl'),
  );

  await arrive([{ ...low, id: 'n-1' }, { ...low, id: 'n-2' }, check, low, done]);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('2 new notifications'));
});

it('hears about one that a change of its own led to', async () => {
  const arrive = await open([]);
  rememberOwnRequest(new Response(null, { headers: { 'X-Correlation-Id': 'mine' } }));
  await arrive([low], 'mine');
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('Galaxy Black is running low'),
  );
});

it('says nothing about one that was dealt with', async () => {
  const arrive = await open([low]);
  await arrive([done, { ...low, read: true }]);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
