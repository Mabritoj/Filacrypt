import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { apiRequest } from './client';
import { queryKeys, refetchOnReturn } from './queryKeys';
import type { LoadedSlot, Printer, SlotDetails } from './types';

const path = (workspaceId: string, printerId?: string) =>
  `/workspaces/${workspaceId}/printers${printerId ? `/${printerId}` : ''}`;

/** The workspace's printers, oldest first, with what is loaded in each. */
export function usePrinters(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.printers(workspaceId),
    queryFn: async () => {
      const { printers } = await apiRequest<{ printers: Printer[] }>(
        path(workspaceId),
        'fetch printers',
      );
      return printers;
    },
    ...refetchOnReturn,
    enabled: !!workspaceId,
  });
}

/** One slot, with the spools that were in it before. */
export function useSlot(workspaceId: string, printerId: string, slot: number) {
  return useQuery({
    queryKey: queryKeys.slot(workspaceId, printerId, slot),
    queryFn: async () => {
      const answer = await apiRequest<{ slot: SlotDetails }>(
        `${path(workspaceId, printerId)}/slots/${slot}`,
        'fetch slot',
      );
      return answer.slot;
    },
    enabled: !!workspaceId,
  });
}

export type PrinterInput = Pick<Printer, 'name' | 'slotCount' | 'slotWord'>;

const refreshPrinters = (queryClient: QueryClient, workspaceId: string) =>
  queryClient.invalidateQueries({ queryKey: queryKeys.printers(workspaceId) });

/** Loading and unloading change up to two printers and two spools, so read them all again. */
const refreshPrintersAndSpools = (queryClient: QueryClient, workspaceId: string) =>
  Promise.all([
    refreshPrinters(queryClient, workspaceId),
    queryClient.invalidateQueries({ queryKey: queryKeys.spools(workspaceId) }),
  ]);

/** Adds a printer, or changes the one with `id`. */
export function useSavePrinter(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...input }: Partial<PrinterInput> & { id?: string }) => {
      const { printer } = await apiRequest<{ printer: Printer }>(
        path(workspaceId, id),
        id ? 'update printer' : 'add printer',
        { method: id ? 'PATCH' : 'POST', body: input },
      );
      return printer;
    },
    onSettled: () => refreshPrinters(queryClient, workspaceId),
  });
}

export function useDeletePrinter(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest(path(workspaceId, id), 'remove printer', { method: 'DELETE' }),
    onSettled: () => refreshPrintersAndSpools(queryClient, workspaceId),
  });
}

export interface SlotTarget {
  printerId: string;
  slot: number;
  /**
   * What the person saw in the slot, `null` for nothing. If it holds something
   * else by now, the API changes nothing and answers `SLOT_CHANGED`.
   */
  expectedSpoolId: string | null;
}

/** Puts a spool in a slot, unloading what was there. It's finished once the page has the result. */
export function useLoadSpool(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      printerId,
      slot,
      ...body
    }: SlotTarget & { spoolId: string }): Promise<LoadedSlot> => {
      const { loaded } = await apiRequest<{ loaded: LoadedSlot }>(
        `${path(workspaceId, printerId)}/slots/${slot}`,
        'load spool',
        { method: 'PUT', body },
      );
      return loaded;
    },
    // Also after a failure: someone else may have changed the slot first.
    onSettled: () => refreshPrintersAndSpools(queryClient, workspaceId),
  });
}

export function useUnloadSlot(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ printerId, slot, expectedSpoolId }: SlotTarget) =>
      apiRequest(
        `${path(workspaceId, printerId)}/slots/${slot}${
          expectedSpoolId ? `?expectedSpoolId=${encodeURIComponent(expectedSpoolId)}` : ''
        }`,
        'unload spool',
        { method: 'DELETE' },
      ),
    onSettled: () => refreshPrintersAndSpools(queryClient, workspaceId),
  });
}
