import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { delay, http, HttpResponse } from 'msw';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockNotifications } from '../api/mock/notifications';
import { mockUser } from '../api/mock/user';
import type { Notification } from '../api/types';
import { server } from '../test/msw/server';
import { NotificationBell } from './NotificationBell';

const API = import.meta.env.VITE_API_URL;

let stored: Notification[];
let readIds: string[][];
let asked: string[];

function Where() {
  const { pathname, search, hash } = useLocation();
  return <output>{pathname + search + hash}</output>;
}
const where = () => screen.getByRole('status').textContent;

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <NotificationBell />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const openList = async (name = 'Notifications, 2 unread') => {
  fireEvent.click(await screen.findByRole('button', { name }));
  return within(screen.getByRole('dialog', { name: 'Notifications' }));
};

beforeEach(() => {
  stored = mockNotifications;
  readIds = [];
  asked = [];
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] })),
    http.get(`${API}/me/notifications`, ({ request }) => {
      asked.push(new URL(request.url).search);
      return HttpResponse.json({
        notifications: stored,
        unreadCount: stored.filter(({ read }) => !read).length,
      });
    }),
    http.patch(`${API}/me/notifications`, async ({ request }) => {
      const body = (await request.json()) as { readIds: string[] };
      readIds.push(body.readIds);
      stored = stored.map((one) => (body.readIds.includes(one.id) ? { ...one, read: true } : one));
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

describe('NotificationBell', () => {
  it('lists what happened, newest first, each linking to where to deal with it', async () => {
    show();
    const list = await openList();

    const items = list.getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toEqual([
      expect.stringMatching(
        /^Unread: Check bracket\.stl.*another material\. The printer restarted.*Galaxy Black · \d+ days ago$/,
      ),
      expect.stringMatching(/^Unread: Galaxy Black is running low150 g left · /),
      expect.stringMatching(/^hinge\.stl needed a spoolDone · /),
    ]);
    const links = list.getAllByRole('link', { name: /bracket|low|hinge/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/inventory/spool-galaxy-black#history',
      '/inventory/spool-galaxy-black',
      '/printers',
    ]);
    expect(asked).toEqual(['?workspaceId=ws-1']);
  });

  it('marks one as read by opening it, and closes', async () => {
    show();
    const list = await openList();
    fireEvent.click(list.getByRole('link', { name: /running low/ }));

    expect(where()).toBe('/inventory/spool-galaxy-black');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeVisible();
    await waitFor(() => expect(readIds).toEqual([['n-low']]));
  });

  it('saves nothing for one that was read before', async () => {
    show();
    const list = await openList();
    fireEvent.click(list.getByRole('link', { name: /hinge/ }));

    expect(where()).toBe('/printers');
    expect(await screen.findByRole('button', { name: 'Notifications, 2 unread' })).toBeVisible();
    expect(readIds).toEqual([]);
  });

  it('marks all as read, and stays open', async () => {
    show();
    const list = await openList();
    fireEvent.click(list.getByRole('button', { name: 'Mark all as read' }));

    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeVisible();
    expect(list.queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument();
    expect(list.queryByText('Unread:')).not.toBeInTheDocument();
    await waitFor(() => expect(readIds).toEqual([['n-check', 'n-low']]));
  });

  it('goes back to unread when that cannot be saved', async () => {
    server.use(
      http.patch(`${API}/me/notifications`, async () => {
        await delay(100);
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    show();
    const list = await openList();
    fireEvent.click(list.getByRole('button', { name: 'Mark all as read' }));

    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Notifications, 2 unread' })).toBeVisible();
  });

  it('shows no more than 9+, and says the whole number', async () => {
    stored = Array.from({ length: 12 }, (_, i) => ({ ...mockNotifications[1], id: `n-${i}` }));
    show();
    expect(await screen.findByRole('button', { name: 'Notifications, 12 unread' })).toBeVisible();
    expect(screen.getByText('9+')).toBeInTheDocument();
  });

  it('says so when there are none', async () => {
    stored = [];
    show();
    const list = await openList('Notifications');
    expect(await list.findByText('Nothing needs you')).toBeInTheDocument();
    expect(list.getByRole('link', { name: 'Notification settings' })).toHaveAttribute(
      'href',
      '/account?tab=notifications',
    );
  });

  it('says so when they did not load', async () => {
    server.use(http.get(`${API}/me/notifications`, () => HttpResponse.json({}, { status: 500 })));
    show();
    const list = await openList('Notifications');
    expect(list.getByRole('status')).toHaveTextContent('Loading notifications…');
    expect(await list.findByRole('alert')).toHaveTextContent("didn't load");
    expect(list.queryByRole('status')).not.toBeInTheDocument();
    expect(list.queryByText('Nothing needs you')).not.toBeInTheDocument();
  });
});
