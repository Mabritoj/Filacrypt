import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockNotificationSettings } from '../../api/mock/notifications';
import { mockWorkspace } from '../../api/mock/workspace';
import type { Workspace } from '../../api/types';
import { renderWithProviders } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { NotificationsSection } from './NotificationsSection';

const url = `${import.meta.env.VITE_API_URL}/me/notification-settings`;
let saved: unknown[];

const show = (workspace: Partial<Workspace> = {}) =>
  renderWithProviders(<NotificationsSection workspace={{ ...mockWorkspace, ...workspace }} />);

beforeEach(() => {
  saved = [];
  server.use(
    http.get(url, () => HttpResponse.json({ settings: mockNotificationSettings })),
    http.patch(url, async ({ request }) => {
      const body = (await request.json()) as object;
      saved.push(body);
      return HttpResponse.json({ settings: { ...mockNotificationSettings, ...body } });
    }),
  );
});

describe('NotificationsSection', () => {
  it('has a switch for each kind, saying when it is sent', async () => {
    show();
    await screen.findByRole('switch', { name: 'A print needs a spool' });

    const switches = screen.getAllByRole<HTMLInputElement>('switch');
    expect(switches.map(({ checked }) => checked)).toEqual([true, true, true]);
    expect(screen.getByRole('switch', { name: 'Spool running low' })).toHaveAccessibleDescription(
      /below the workspace's low-stock alert, now 200 g/,
    );
  });

  it('saves right away, that kind only', async () => {
    show();
    const low = await screen.findByRole('switch', { name: 'Spool running low' });
    fireEvent.click(low);

    await waitFor(() => expect(low).not.toBeChecked());
    await waitFor(() => expect(saved).toEqual([{ low_stock: false }]));
    expect(screen.getByRole('switch', { name: 'Check a print' })).toBeChecked();
  });

  it('goes back when it cannot be saved, and says so', async () => {
    server.use(http.patch(url, () => HttpResponse.json({}, { status: 500 })));
    show();
    const low = await screen.findByRole('switch', { name: 'Spool running low' });
    fireEvent.click(low);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(low).toBeChecked();
  });

  it('offers only what the person can be told about', async () => {
    show({
      callerRole: 'member',
      callerFilamentPermissions: { create: true, read: true, update: false, delete: false },
    });
    expect(await screen.findByRole('switch', { name: 'Spool running low' })).toBeInTheDocument();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
  });

  it('says so when they did not load', async () => {
    server.use(http.get(url, () => HttpResponse.json({}, { status: 500 })));
    show();
    expect(screen.getByRole('status')).toHaveTextContent('Loading your settings…');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});
