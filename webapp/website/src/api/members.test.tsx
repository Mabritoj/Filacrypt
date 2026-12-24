import { describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { server } from '../test/msw/server';
import {
  useMembers,
  useInviteMember,
  useUpdateMemberRole,
  useUpdateMemberPermissions,
  useRemoveMember,
} from './members';
import { mockMembers } from './mock/members';

const MEMBERS_URL = `${import.meta.env.VITE_API_URL}/workspaces/workspace-1/members`;
const [ada, grace, hedy] = mockMembers;

/** Runs a hook against a roster that has already loaded. */
function renderWithRoster<Result>(useHook: () => Result) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['members', 'workspace-1'], mockMembers);
  const { result } = renderHook(useHook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  return {
    hook: result.current,
    roster: () => queryClient.getQueryData(['members', 'workspace-1']),
  };
}

it('useMembers fetches the roster', async () => {
  server.use(http.get(MEMBERS_URL, () => HttpResponse.json({ members: mockMembers })));

  const { result } = renderHook(() => useMembers('workspace-1'), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    ),
  });

  await waitFor(() => expect(result.current.data).toEqual(mockMembers));
});

describe('changing the roster', () => {
  it('useInviteMember sends the email and adds the new member', async () => {
    const katherine = { ...hedy, userId: 'user-4', name: 'Katherine Johnson' };
    let sent: unknown;
    server.use(
      http.post(MEMBERS_URL, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ member: katherine }, { status: 201 });
      }),
    );
    const { hook, roster } = renderWithRoster(() => useInviteMember('workspace-1'));

    await hook.mutateAsync({ email: 'katherine@example.com' });

    expect(sent).toEqual({ email: 'katherine@example.com' });
    expect(roster()).toEqual([ada, grace, hedy, katherine]);
  });

  it('useUpdateMemberRole sends the role and shows the member as saved', async () => {
    let sent: unknown;
    server.use(
      http.patch(`${MEMBERS_URL}/user-3/role`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ member: { ...hedy, role: 'admin' } });
      }),
    );
    const { hook, roster } = renderWithRoster(() => useUpdateMemberRole('workspace-1'));

    await hook.mutateAsync({ userId: 'user-3', role: 'admin' });

    expect(sent).toEqual({ role: 'admin' });
    expect(roster()).toEqual([ada, grace, { ...hedy, role: 'admin' }]);
  });

  it('useUpdateMemberPermissions sends only the changed permission', async () => {
    const saved = { ...hedy, filamentPermissions: { ...hedy.filamentPermissions!, create: true } };
    let sent: unknown;
    server.use(
      http.patch(`${MEMBERS_URL}/user-3/permissions`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ member: saved });
      }),
    );
    const { hook, roster } = renderWithRoster(() => useUpdateMemberPermissions('workspace-1'));

    await hook.mutateAsync({ userId: 'user-3', filamentPermissions: { create: true } });

    expect(sent).toEqual({ filamentPermissions: { create: true } });
    expect(roster()).toEqual([ada, grace, saved]);
  });

  it('useRemoveMember takes the member off, or leaves them when it fails', async () => {
    server.use(
      http.delete(`${MEMBERS_URL}/user-3`, () => new HttpResponse(null, { status: 500 }), {
        once: true,
      }),
      http.delete(`${MEMBERS_URL}/user-3`, () => new HttpResponse(null, { status: 204 })),
    );
    const { hook, roster } = renderWithRoster(() => useRemoveMember('workspace-1'));

    await expect(hook.mutateAsync({ userId: 'user-3' })).rejects.toThrow('Failed to remove member');
    expect(roster()).toEqual(mockMembers);

    await hook.mutateAsync({ userId: 'user-3' });
    expect(roster()).toEqual([ada, grace]);
  });
});
