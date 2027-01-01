import { expect, test } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server';
import { refusal, renderWithProviders } from '../../test/helpers';
import { MembersSection } from './MembersSection';
import { mockMembers } from '../../api/mock/members';

const API_URL = import.meta.env.VITE_API_URL;

function stubMembers() {
  server.use(
    http.get(`${API_URL}/workspaces/workspace-1/members`, () =>
      HttpResponse.json({ members: mockMembers }),
    ),
  );
}

test('renders without crashing and lists every member', async () => {
  stubMembers();
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="owner" />);

  await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument());
  expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
  expect(screen.getByText('Hedy Lamarr')).toBeInTheDocument();
});

test('a member-role caller sees the roster but no invite form or role controls', async () => {
  stubMembers();
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="member" />);

  await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument());
  expect(screen.queryByRole('textbox', { name: /email/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
});

test('an admin caller sees permission toggles but no role dropdown', async () => {
  stubMembers();
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="admin" />);

  await waitFor(() => expect(screen.getByText('Hedy Lamarr')).toBeInTheDocument());
  expect(screen.getByRole('checkbox', { name: /read/i })).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: /role/i })).not.toBeInTheDocument();
});

test('owner can invite a member by email', async () => {
  stubMembers();
  server.use(
    http.post(`${API_URL}/workspaces/workspace-1/members`, async ({ request }) => {
      const body = await request.json();
      expect(body).toEqual({ email: 'new@example.com' });
      return HttpResponse.json(
        { member: { ...mockMembers[2], userId: 'user-4', email: 'new@example.com' } },
        { status: 201 },
      );
    }),
  );

  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="owner" />);
  await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument());

  fireEvent.change(screen.getByRole('textbox', { name: /email/i }), {
    target: { value: 'new@example.com' },
  });
  fireEvent.click(screen.getByRole('button', { name: /invite/i }));

  await waitFor(() => expect(screen.getByText('new@example.com')).toBeInTheDocument());
});

test('says beside the email what is wrong with it, until it is changed', async () => {
  stubMembers();
  const fields = [{ field: 'email', message: "isn't in the right format" }];
  server.use(http.post(`${API_URL}/workspaces/workspace-1/members`, () => refusal(...fields)));
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="owner" />);
  await screen.findByText('Ada Lovelace');
  const email = screen.getByRole('textbox', { name: /email/i });

  fireEvent.change(email, { target: { value: 'new@example' } });
  fireEvent.click(screen.getByRole('button', { name: /invite/i }));
  await waitFor(() => expect(email).toHaveAccessibleDescription("Isn't in the right format."));
  expect(screen.queryByText('Refused')).not.toBeInTheDocument();

  fireEvent.change(email, { target: { value: 'new@example.com' } });
  await waitFor(() => expect(email).not.toHaveAccessibleDescription());
});

test('owner can remove a member after confirming', async () => {
  stubMembers();
  server.use(
    http.delete(
      `${API_URL}/workspaces/workspace-1/members/user-3`,
      () => new HttpResponse(null, { status: 204 }),
    ),
  );

  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="owner" />);
  await waitFor(() => expect(screen.getByText('Hedy Lamarr')).toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: /remove hedy lamarr/i }));
  fireEvent.click(screen.getByRole('button', { name: /^remove$/i }));

  await waitFor(() => expect(screen.queryByText('Hedy Lamarr')).not.toBeInTheDocument());
});

test('a 403 while inviting shows the fixed permission-denied message', async () => {
  stubMembers();
  server.use(
    http.post(
      `${API_URL}/workspaces/workspace-1/members`,
      () => new HttpResponse(null, { status: 403 }),
    ),
  );

  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="admin" />);
  await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument());

  fireEvent.change(screen.getByRole('textbox', { name: /email/i }), {
    target: { value: 'nobody@example.com' },
  });
  fireEvent.click(screen.getByRole('button', { name: /invite/i }));

  await waitFor(() =>
    expect(screen.getByText("You don't have permission to do that.")).toBeInTheDocument(),
  );
});

test("the workspace owner's own row has no remove button", async () => {
  stubMembers();
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="owner" />);

  await waitFor(() => expect(screen.getByText('Ada Lovelace')).toBeInTheDocument());
  expect(screen.queryByRole('button', { name: /remove ada lovelace/i })).not.toBeInTheDocument();
});

test.each([
  ['owner', ['Remove Grace Hopper', 'Remove Hedy Lamarr']],
  ['admin', ['Remove Hedy Lamarr']],
  ['member', []],
] as const)('who the %s can remove: only the owner an admin', async (callerRole, expected) => {
  stubMembers();
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole={callerRole} />);

  await screen.findByText('Grace Hopper');
  const buttons = screen.queryAllByRole('button', { name: /^remove/i });
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(expected);
});

/** Accepts a change to Hedy, returning what was sent. */
function acceptChange(what: 'role' | 'permissions', change: object, status = 200) {
  const sent: unknown[] = [];
  server.use(
    http.patch(`${API_URL}/workspaces/workspace-1/members/user-3/${what}`, async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(
        status === 200
          ? { member: { ...mockMembers[2], ...change } }
          : { error: { message: "That didn't work." } },
        { status },
      );
    }),
  );
  return sent;
}

test('an owner can make a member an admin, who then has full access', async () => {
  stubMembers();
  const sent = acceptChange('role', { role: 'admin' });
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="owner" />);

  fireEvent.change(await screen.findByLabelText('Role for Hedy Lamarr'), {
    target: { value: 'admin' },
  });

  await waitFor(() => expect(screen.getByLabelText('Role for Hedy Lamarr')).toHaveValue('admin'));
  expect(sent).toEqual([{ role: 'admin' }]);
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.getAllByText('Full access')).toHaveLength(3);
});

test('permissions are changed one at a time', async () => {
  stubMembers();
  const filamentPermissions = { create: false, read: true, update: true, delete: false };
  const sent = acceptChange('permissions', { filamentPermissions });
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="admin" />);

  fireEvent.click(await screen.findByRole('checkbox', { name: 'update' }));

  await waitFor(() => expect(screen.getByRole('checkbox', { name: 'update' })).toBeChecked());
  expect(sent).toEqual([{ filamentPermissions: { update: true } }]);
});

test('says when a change to a member fails, and leaves them as they were', async () => {
  stubMembers();
  acceptChange('permissions', {}, 500);
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="admin" />);

  fireEvent.click(await screen.findByRole('checkbox', { name: 'update' }));

  expect(await screen.findByText("That didn't work.")).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'update' })).not.toBeChecked();
});

test('keeps the question open when removing someone fails', async () => {
  stubMembers();
  server.use(
    http.delete(`${API_URL}/workspaces/workspace-1/members/user-3`, () =>
      HttpResponse.json({ error: { message: 'Failed to remove member' } }, { status: 500 }),
    ),
  );
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="owner" />);

  fireEvent.click(await screen.findByRole('button', { name: 'Remove Hedy Lamarr' }));
  const dialog = screen.getByRole('dialog', { name: 'Remove Hedy Lamarr?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));

  expect(await within(dialog).findByText('Failed to remove member')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByText('Hedy Lamarr')).toBeInTheDocument();
});

test('lists the owner first, then admins, then members by when they joined', async () => {
  const [ada, grace, hedy] = mockMembers;
  const earlier = {
    ...hedy,
    userId: 'user-9',
    name: 'Mary Shaw',
    joinedAt: '2025-03-01T00:00:00Z',
  };
  server.use(
    http.get(`${API_URL}/workspaces/workspace-1/members`, () =>
      HttpResponse.json({ members: [hedy, grace, earlier, ada] }),
    ),
  );
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="member" />);

  const rows = await screen.findAllByRole('listitem');
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringContaining('Ada Lovelace'),
    expect.stringContaining('Grace Hopper'),
    expect.stringContaining('Mary Shaw'),
    expect.stringContaining('Hedy Lamarr'),
  ]);
  // Someone who can't change permissions still sees what they are.
  expect(rows[3]).toHaveTextContent('read');
});

test('says when the roster does not load', async () => {
  server.use(
    http.get(`${API_URL}/workspaces/workspace-1/members`, () =>
      HttpResponse.json({ error: { message: 'Failed to list members' } }, { status: 500 }),
    ),
  );
  renderWithProviders(<MembersSection workspaceId="workspace-1" callerRole="owner" />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading members…');
  expect(await screen.findByText("The members didn't load.")).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
