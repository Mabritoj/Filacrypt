import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiError, apiFind, apiRequest } from './client';
import { queryKeys, refetchOnReturn } from './queryKeys';
import type { Spool } from './types';

/**
 * Every spool in the workspace. A part of a page that only sometimes shows them
 * passes `enabled`, so the list isn't read while it doesn't.
 */
export function useSpools(workspaceId: string, { enabled = true } = {}) {
  return useQuery({
    queryKey: queryKeys.spools(workspaceId),
    queryFn: async () => {
      const { spools } = await apiRequest<{ spools: Spool[] }>(
        `/workspaces/${workspaceId}/spools`,
        'fetch spools',
      );
      return spools;
    },
    ...refetchOnReturn,
    enabled: enabled && !!workspaceId,
  });
}

/** One spool, or `null` when there's no such spool. */
export function useSpool(workspaceId: string, id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.spool(workspaceId, id),
    queryFn: async () => {
      const found = await apiFind<{ spool: Spool }>(
        `/workspaces/${workspaceId}/spools/${id}`,
        'fetch spool',
      );
      return found && found.spool;
    },
    // Coming from the inventory, show the copy it already has while this loads.
    placeholderData: () =>
      queryClient
        .getQueryData<Spool[]>(queryKeys.spools(workspaceId))
        ?.find((spool) => spool.id === id),
    ...refetchOnReturn,
    enabled: !!workspaceId && !!id,
  });
}

/**
 * Applies a saved change to the cached list. A list that hasn't loaded yet is
 * left alone: it will include the change when it does.
 */
async function updateSpoolList(
  queryClient: QueryClient,
  workspaceId: string,
  change: (spools: Spool[]) => Spool[],
) {
  const queryKey = queryKeys.spools(workspaceId);
  if (queryClient.getQueryData(queryKey) === undefined) {
    // One already on its way may have been read before the change.
    await queryClient.invalidateQueries({ queryKey, exact: true });
    return;
  }
  const reading = queryClient.isFetching({ queryKey, exact: true }) > 0;
  if (reading) await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData<Spool[]>(queryKey, (spools) => spools && change(spools));
  // A read that was under way may have started before the change, so start it over.
  if (reading) void queryClient.invalidateQueries({ queryKey, exact: true });
}

/** What adding a spool sends. The API knows the rest, and refuses it. */
export type NewSpool = Omit<
  Spool,
  | 'id'
  | 'workspaceId'
  | 'addedBy'
  | 'createdAt'
  | 'updatedAt'
  | 'loadedInPrinterId'
  | 'loadedInSlot'
>;

/** The fields to change. `null` clears an optional one. */
export type SpoolUpdates = { [Key in keyof Spool]?: Spool[Key] | null };

export interface SpoolChange {
  id: string;
  updates: SpoolUpdates;
  /** What it weighs as far as the person knows. If a print changed that, it's a `WEIGHT_CHANGED`. */
  expectedRemainingWeightG?: number;
}

export function useUpdateSpool(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates, expectedRemainingWeightG }: SpoolChange) => {
      const { spool } = await apiRequest<{ spool: Spool }>(
        `/workspaces/${workspaceId}/spools/${id}`,
        'update spool',
        { method: 'PATCH', body: { ...updates, expectedRemainingWeightG } },
      );
      return spool;
    },
    onSuccess: async (spool, { updates }) => {
      const queryKey = queryKeys.spool(workspaceId, spool.id);
      // A read still under way may have started before the change.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, spool);
      // The API adds each new weight to the spool's history.
      if (updates.remainingWeightG !== undefined) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.usageEvents(workspaceId, spool.id),
        });
      }
      await updateSpoolList(queryClient, workspaceId, (spools) =>
        spools.map((existing) => (existing.id === spool.id ? spool : existing)),
      );
    },
    onError: async (error, { id }) => {
      if (!(error instanceof ApiError) || error.code !== 'WEIGHT_CHANGED') return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.spools(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.usageEvents(workspaceId, id) }),
      ]);
    },
  });
}

export function useDeleteSpool(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/workspaces/${workspaceId}/spools/${id}`, 'delete spool', { method: 'DELETE' }),
    onSuccess: async (_data, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.spool(workspaceId, id) });
      // It may have been in a printer.
      void queryClient.invalidateQueries({ queryKey: queryKeys.printers(workspaceId) });
      await updateSpoolList(queryClient, workspaceId, (spools) =>
        spools.filter((spool) => spool.id !== id),
      );
    },
  });
}

export function useAddSpool(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewSpool) => {
      const { spool } = await apiRequest<{ spool: Spool }>(
        `/workspaces/${workspaceId}/spools`,
        'create spool',
        { method: 'POST', body: input },
      );
      return spool;
    },
    onSuccess: async (spool) => {
      queryClient.setQueryData(queryKeys.spool(workspaceId, spool.id), spool);
      await updateSpoolList(queryClient, workspaceId, (spools) => [...spools, spool]);
    },
  });
}
