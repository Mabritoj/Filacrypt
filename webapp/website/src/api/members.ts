import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { apiRequest } from './client';
import { queryKeys } from './queryKeys';
import type { FilamentPermissions, WorkspaceMember } from './types';

export function useMembers(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.members(workspaceId),
    queryFn: async () => {
      const { members } = await apiRequest<{ members: WorkspaceMember[] }>(
        `/workspaces/${workspaceId}/members`,
        'fetch members',
      );
      return members;
    },
    enabled: !!workspaceId,
  });
}

function replaceMember(queryClient: QueryClient, workspaceId: string, member: WorkspaceMember) {
  queryClient.setQueryData<WorkspaceMember[]>(queryKeys.members(workspaceId), (existing) =>
    existing ? [...existing.filter((m) => m.userId !== member.userId), member] : [member],
  );
}

/** A change that answers with the member it changed, which then replaces the cached one. */
function useMemberMutation<Input>(
  workspaceId: string,
  save: (input: Input) => Promise<{ member: WorkspaceMember }>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: Input) => (await save(input)).member,
    onSuccess: (member) => replaceMember(queryClient, workspaceId, member),
  });
}

export function useInviteMember(workspaceId: string) {
  return useMemberMutation(workspaceId, ({ email }: { email: string }) =>
    apiRequest(`/workspaces/${workspaceId}/members`, 'invite member', {
      method: 'POST',
      body: { email },
    }),
  );
}

export function useUpdateMemberRole(workspaceId: string) {
  return useMemberMutation(
    workspaceId,
    ({ userId, role }: { userId: string; role: 'admin' | 'member' }) =>
      apiRequest(`/workspaces/${workspaceId}/members/${userId}/role`, 'update role', {
        method: 'PATCH',
        body: { role },
      }),
  );
}

export function useUpdateMemberPermissions(workspaceId: string) {
  return useMemberMutation(
    workspaceId,
    ({
      userId,
      filamentPermissions,
    }: {
      userId: string;
      filamentPermissions: Partial<FilamentPermissions>;
    }) =>
      apiRequest(`/workspaces/${workspaceId}/members/${userId}/permissions`, 'update permissions', {
        method: 'PATCH',
        body: { filamentPermissions },
      }),
  );
}

export function useRemoveMember(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId }: { userId: string }) =>
      apiRequest(`/workspaces/${workspaceId}/members/${userId}`, 'remove member', {
        method: 'DELETE',
      }),
    onSuccess: (_data, { userId }) => {
      queryClient.setQueryData<WorkspaceMember[]>(queryKeys.members(workspaceId), (existing) =>
        existing?.filter((m) => m.userId !== userId),
      );
    },
  });
}
