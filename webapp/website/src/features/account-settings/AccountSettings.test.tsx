import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse, delay } from 'msw';
import { refusal } from '../../test/helpers';
import { server } from '../../test/msw/server';
import { AccountSettings } from './AccountSettings';
import { mockUser } from '../../api/mock/user';
import { mockWorkspace } from '../../api/mock/workspace';
import { mockNotificationSettings } from '../../api/mock/notifications';
import { mockMembers } from '../../api/mock/members';
import { mockDeletionImpact } from '../../api/mock/deletionImpact';
import type { DeletionImpactWorkspace } from '../../api/user';

import { signOut } from 'aws-amplify/auth';

const mockSignOut = vi.mocked(signOut);

function renderAccountSettings(
  deletionImpactWorkspaces: DeletionImpactWorkspace[] = [],
  path = '/account',
) {
  server.use(
    http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
      HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
    ),
    http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () =>
      HttpResponse.json({ workspace: mockWorkspace }),
    ),
    http.patch(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ workspace: { ...mockWorkspace, ...body } });
    }),
    http.patch(`${import.meta.env.VITE_API_URL}/me`, async ({ request }) => {
      const body = (await request.json()) as { preferences: Record<string, unknown> };
      return HttpResponse.json({
        user: { ...mockUser, preferences: { ...mockUser.preferences, ...body.preferences } },
      });
    }),
    http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/members`, () =>
      HttpResponse.json({ members: mockMembers }),
    ),
    http.get(`${import.meta.env.VITE_API_URL}/me/deletion-impact`, () =>
      HttpResponse.json({ workspaces: deletionImpactWorkspaces }),
    ),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <AccountSettings />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('AccountSettings', () => {
  beforeEach(() => {
    mockSignOut.mockClear();
  });

  it('renders read-only profile fields, preferences, and inventory defaults pre-filled from real data', async () => {
    renderAccountSettings();

    expect(await screen.findByText(mockUser.name)).toBeInTheDocument();
    expect(screen.getByText(mockUser.username)).toBeInTheDocument();
    expect(screen.getByText(mockUser.email)).toBeInTheDocument();
    expect(screen.getByText('✓ Verified')).toBeInTheDocument();
    expect(screen.queryByDisplayValue(mockUser.name)).not.toBeInTheDocument();

    expect(screen.getByRole('radio', { name: 'Grams' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'NFC scan' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByDisplayValue(String(mockWorkspace.lowStockThresholdG))).toBeInTheDocument();
    expect(screen.getByDisplayValue(String(mockWorkspace.defaultDiameterMm))).toBeInTheDocument();
  });

  it('says so when they do not load, and tries again', async () => {
    renderAccountSettings();
    server.use(
      http.get(
        `${import.meta.env.VITE_API_URL}/workspaces/ws-1`,
        () => new HttpResponse(null, { status: 500 }),
        { once: true },
      ),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent("Your settings didn't load.");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(mockUser.username)).toBeInTheDocument();
  });

  it('saves edited preference and inventory-default changes together', async () => {
    const { queryClient } = renderAccountSettings();
    await screen.findByText(mockUser.name);

    fireEvent.click(screen.getByRole('radio', { name: 'Kilograms' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Manual entry' }));
    fireEvent.change(screen.getByDisplayValue(String(mockWorkspace.lowStockThresholdG)), {
      target: { value: '150' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument());

    expect(queryClient.getQueryData<typeof mockUser>(['user'])?.preferences.weightUnit).toBe('kg');
    expect(queryClient.getQueryData<typeof mockUser>(['user'])?.preferences.defaultEntryMode).toBe(
      'manual',
    );
    expect(
      queryClient.getQueryData<typeof mockWorkspace>(['workspace', 'ws-1'])?.lowStockThresholdG,
    ).toBe(150);
  });

  it('cancel reverts unsaved edits back to the last-saved values', async () => {
    renderAccountSettings();
    await screen.findByText(mockUser.name);

    fireEvent.click(screen.getByRole('radio', { name: 'Kilograms' }));
    expect(screen.getByRole('radio', { name: 'Kilograms' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('radio', { name: 'Grams' })).toHaveAttribute('aria-checked', 'true');
  });

  it('shows an error message if saving preferences fails, without crashing', async () => {
    renderAccountSettings();
    await screen.findByText(mockUser.name);
    server.use(
      http.patch(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Could not save preferences' } },
          { status: 500 },
        ),
      ),
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Kilograms' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Could not save preferences')).toBeInTheDocument();
    // Still there to try again.
    expect(screen.getByRole('radio', { name: 'Kilograms' })).toBeChecked();
  });

  it('shows a setting the API refuses beside it, until it is changed', async () => {
    renderAccountSettings();
    await screen.findByText(mockUser.name);
    const fields = [{ field: 'defaultDiameterMm', message: 'must be above 0' }];
    server.use(
      http.patch(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () => refusal(...fields)),
    );
    const diameter = screen.getByLabelText('Default diameter');
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    fireEvent.change(diameter, { target: { value: '0' } });
    save();
    await waitFor(() => expect(diameter).toHaveAccessibleDescription('Must be above 0.'));
    expect(screen.queryByText('Refused')).not.toBeInTheDocument();

    fireEvent.change(diameter, { target: { value: '2.85' } });
    await waitFor(() => expect(diameter).not.toHaveAccessibleDescription());
  });

  it('saves only what was edited, so a theme changed from the menu stays changed', async () => {
    renderAccountSettings();
    await screen.findByText(mockUser.name);
    const saved: unknown[] = [];
    server.use(
      http.patch(`${import.meta.env.VITE_API_URL}/me`, async ({ request }) => {
        saved.push(await request.json());
        return HttpResponse.json({ user: mockUser });
      }),
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Kilograms' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByRole('button', { name: 'Saved' });
    expect(saved).toEqual([{ preferences: { weightUnit: 'kg' } }]);
  });

  it('keeps unsaved edits while looking at the Members tab', async () => {
    renderAccountSettings();
    await screen.findByText(mockUser.name);

    fireEvent.click(screen.getByRole('radio', { name: 'Kilograms' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Members' }));
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));

    expect(screen.getByRole('radio', { name: 'Kilograms' })).toBeChecked();
  });

  it('opens on the tab its address names, and on General for one it does not have', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/me/notification-settings`, () =>
        HttpResponse.json({ settings: mockNotificationSettings }),
      ),
    );
    const { unmount } = renderAccountSettings([], '/account?tab=notifications');
    expect(await screen.findByRole('switch', { name: 'Spool running low' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    unmount();

    renderAccountSettings([], '/account?tab=nope');
    expect(await screen.findByRole('tab', { name: 'General', selected: true })).toBeInTheDocument();
  });

  it('shows an error message if account deletion fails', async () => {
    renderAccountSettings();
    await screen.findByText(mockUser.name);

    server.use(
      http.delete(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'Could not delete account' } },
          { status: 500 },
        ),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.change(await screen.findByLabelText('Confirm email address'), {
      target: { value: mockUser.email },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Could not delete account')).toBeInTheDocument();
  });

  describe('Delete account', () => {
    it('keeps the Delete button disabled until the typed email matches (case-insensitively)', async () => {
      renderAccountSettings();
      await screen.findByText(mockUser.name);

      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));

      const dialog = await screen.findByRole('dialog');
      const confirmInput = within(dialog).getByRole('textbox', { name: /confirm/i });
      const confirmDeleteButton = within(dialog).getByRole('button', { name: 'Delete' });

      expect(confirmDeleteButton).toBeDisabled();

      fireEvent.change(confirmInput, { target: { value: 'wrong@example.com' } });
      expect(confirmDeleteButton).toBeDisabled();

      fireEvent.change(confirmInput, { target: { value: mockUser.email.toUpperCase() } });
      expect(confirmDeleteButton).not.toBeDisabled();
    });

    it('deletes the account, signs out, and navigates home on confirm', async () => {
      let deleteCalled = false;
      server.use(
        http.delete(`${import.meta.env.VITE_API_URL}/me`, () => {
          deleteCalled = true;
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderAccountSettings();
      await screen.findByText(mockUser.name);

      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.change(within(dialog).getByRole('textbox', { name: /confirm/i }), {
        target: { value: mockUser.email },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

      await waitFor(() => expect(deleteCalled).toBe(true));
      await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
    });

    it('closes the modal without deleting when Cancel is clicked', async () => {
      renderAccountSettings();
      await screen.findByText(mockUser.name);

      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it("doesn't go on when the workspaces can't be checked", async () => {
      renderAccountSettings();
      await screen.findByText(mockUser.name);
      server.use(
        http.get(`${import.meta.env.VITE_API_URL}/me/deletion-impact`, () =>
          HttpResponse.json(
            { error: { code: 'INTERNAL_ERROR', message: 'Could not check your workspaces' } },
            { status: 500 },
          ),
        ),
      );

      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));

      expect(await screen.findByText('Could not check your workspaces')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('deleting an account with an owned multi-member workspace shows the resolution modal first', async () => {
      renderAccountSettings(mockDeletionImpact);
      await screen.findByText(mockUser.name);

      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));

      expect(
        await screen.findByText(/choose what happens to your workspaces/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/type.*to confirm/i)).not.toBeInTheDocument();

      const dialog = within(screen.getByRole('dialog'));
      fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('carries the chosen workspace resolution from the impact modal through the email-confirm modal into the DELETE /me request', async () => {
      let capturedBody: unknown;
      server.use(
        http.delete(`${import.meta.env.VITE_API_URL}/me`, async ({ request }) => {
          capturedBody = await request.json();
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderAccountSettings(mockDeletionImpact);
      await screen.findByText(mockUser.name);

      // Step 1: open the deletion-impact resolution modal.
      fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
      const impactDialog = await screen.findByRole('dialog', {
        name: /choose what happens to your workspaces/i,
      });

      // Step 2: resolve the one listed workspace ("Grace's Garage", ws-2) as
      // "delete this workspace", then continue.
      fireEvent.click(within(impactDialog).getByRole('radio', { name: /delete this workspace/i }));
      fireEvent.click(within(impactDialog).getByRole('button', { name: /continue/i }));

      // Step 3: the resolution modal closes and the email-confirm modal opens.
      await waitFor(() =>
        expect(
          screen.queryByRole('dialog', { name: /choose what happens to your workspaces/i }),
        ).not.toBeInTheDocument(),
      );
      const confirmDialog = await screen.findByRole('dialog', { name: /delete your account/i });

      // Step 4: type the confirmation email and delete.
      fireEvent.change(within(confirmDialog).getByLabelText('Confirm email address'), {
        target: { value: mockUser.email },
      });
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete' }));

      await waitFor(() => expect(capturedBody).toBeDefined());
      expect(capturedBody).toEqual({
        workspaceResolutions: { 'ws-2': { action: 'delete' } },
      });
    });
  });

  describe('General / Members tabs', () => {
    it('shows General-tab content by default and hides the Members roster', async () => {
      renderAccountSettings();
      await screen.findByText(mockUser.name);

      expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.queryByRole('heading', { name: 'Members' })).not.toBeInTheDocument();
    });

    it('switches to the Members tab and hides General-tab content', async () => {
      renderAccountSettings();
      await screen.findByText(mockUser.name);

      fireEvent.click(screen.getByRole('tab', { name: 'Members' }));

      expect(await screen.findByRole('heading', { name: 'Members' })).toBeInTheDocument();
      expect(await screen.findByText(mockMembers[0].email)).toBeInTheDocument();
      expect(screen.queryByText(mockUser.username)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Delete account' })).not.toBeInTheDocument();
    });
  });

  it('has connections for owners and admins only', async () => {
    renderAccountSettings();
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/connections`, () =>
        HttpResponse.json({ connections: [] }),
      ),
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1/printers`, () =>
        HttpResponse.json({ printers: [] }),
      ),
    );
    fireEvent.click(await screen.findByRole('tab', { name: 'Connections' }));
    expect(screen.getByRole('button', { name: 'Add connection' })).toBeInTheDocument();
  });

  it('has no connections tab for a member', async () => {
    renderAccountSettings();
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, () =>
        HttpResponse.json({ workspace: { ...mockWorkspace, callerRole: 'member' } }),
      ),
    );

    expect(await screen.findByRole('tab', { name: 'Members' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Connections' })).not.toBeInTheDocument();
  });

  it('shows the header while account data is still loading', async () => {
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/me`, () =>
        HttpResponse.json({ user: mockUser, workspaceIds: ['ws-1'] }),
      ),
      http.get(`${import.meta.env.VITE_API_URL}/workspaces/ws-1`, async () => {
        await delay('infinite');
        return HttpResponse.json({ workspace: mockWorkspace });
      }),
      http.get(`${import.meta.env.VITE_API_URL}/me/deletion-impact`, () =>
        HttpResponse.json({ workspaces: [] }),
      ),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AccountSettings />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Filacrypt')).toBeInTheDocument();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });
});
