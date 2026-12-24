import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from './client';
import { queryKeys } from './queryKeys';
import type { Workspace } from './types';

export function useWorkspace(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.workspace(workspaceId),
    queryFn: async () => {
      const { workspace } = await apiRequest<{ workspace: Workspace }>(
        `/workspaces/${workspaceId}`,
        'fetch workspace',
      );
      return workspace;
    },
    staleTime: Infinity,
    enabled: !!workspaceId,
  });
}

export type UpdateWorkspaceInput = Partial<
  Pick<
    Workspace,
    'lowStockThresholdG' | 'defaultDiameterMm' | 'defaultEmptySpoolWeightG' | 'defaultPrinterId'
  >
>;

export function useUpdateWorkspace(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateWorkspaceInput) => {
      const { workspace } = await apiRequest<{ workspace: Workspace }>(
        `/workspaces/${workspaceId}`,
        'update workspace',
        { method: 'PATCH', body: input },
      );
      return workspace;
    },
    onSuccess: (workspace) => {
      // Merge, don't replace: this entry is never refetched, so a field missing from
      // the response would otherwise be gone until the next visit.
      queryClient.setQueryData<Workspace>(queryKeys.workspace(workspaceId), (prev) =>
        prev ? { ...prev, ...workspace } : workspace,
      );
    },
  });
}
