import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { User, UserPreferences } from './types';
import { apiFind, apiRequest } from './client';
import { queryKeys } from './queryKeys';

export interface UserWithWorkspaces extends User {
  workspaceIds: string[];
}

export interface DeletionImpactWorkspace {
  workspaceId: string;
  name: string;
  members: { userId: string; name: string; role: string }[];
}

export type WorkspaceResolution = { action: 'reassign'; newOwnerId: string } | { action: 'delete' };

/**
 * The shared workspaces someone has to decide about before deleting their
 * account. It's only looked up when asked for, with `refetch`: it reads every
 * workspace they're in, and has to be right at that moment.
 */
export function useDeletionImpact() {
  return useQuery({
    queryKey: queryKeys.deletionImpact,
    queryFn: async () => {
      const { workspaces } = await apiRequest<{ workspaces: DeletionImpactWorkspace[] }>(
        '/me/deletion-impact',
        'check account deletion impact',
      );
      return workspaces;
    },
    enabled: false,
  });
}

interface UserResponse {
  user: User;
  workspaceIds: string[];
}

const toUser = ({ user, workspaceIds }: UserResponse): UserWithWorkspaces => ({
  ...user,
  workspaceIds,
});

/** The signed-in user, or `null` until they've set up a profile. */
export function useUser() {
  return useQuery({
    queryKey: queryKeys.user,
    queryFn: async () => {
      const found = await apiFind<UserResponse>('/me', 'fetch user');
      return found && toUser(found);
    },
    staleTime: Infinity,
  });
}

const DEFAULT_PREFERENCES: UserPreferences = {
  weightUnit: 'g',
  temperatureUnit: 'C',
  lengthUnit: 'm',
  currency: 'USD',
  theme: 'dark',
  defaultEntryMode: 'nfc',
  materialOrder: [],
};

export function usePreferences(): UserPreferences {
  const { data } = useUser();
  return { ...DEFAULT_PREFERENCES, ...data?.preferences };
}

export interface SetupProfileInput {
  name: string;
  username: string;
}

export function useSetupProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SetupProfileInput) =>
      toUser(
        await apiRequest<UserResponse>('/user/setup', 'set up profile', {
          method: 'POST',
          body: input,
        }),
      ),
    onSuccess: (user) => {
      queryClient.setQueryData(queryKeys.user, user);
    },
  });
}

export function useUpdateUserPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (preferences: Partial<UserPreferences>) => {
      const { user } = await apiRequest<{ user: User }>('/me', 'update preferences', {
        method: 'PATCH',
        body: { preferences },
      });
      return user;
    },
    onSuccess: (user) => {
      queryClient.setQueryData<UserWithWorkspaces | null>(queryKeys.user, (current) =>
        current ? { ...current, ...user } : current,
      );
    },
  });
}

export function useDeleteAccount() {
  return useMutation({
    mutationFn: (input: { workspaceResolutions: Record<string, WorkspaceResolution> }) =>
      apiRequest('/me', 'delete account', { method: 'DELETE', body: input }),
  });
}
