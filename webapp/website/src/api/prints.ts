import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { apiRequest } from './client';
import { queryKeys, refetchOnReturn } from './queryKeys';
import type { NewPrint, WaitingPart } from './types';

/** The parts of prints that nobody knows the spool of, latest first. */
export function useWaitingPrints(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.waitingPrints(workspaceId),
    queryFn: async () => {
      const { waiting } = await apiRequest<{ waiting: WaitingPart[] }>(
        `/workspaces/${workspaceId}/prints/needs-spool`,
        'fetch prints that need a spool',
      );
      return waiting;
    },
    ...refetchOnReturn,
    enabled: !!workspaceId,
  });
}

/** A print changes the weight and history of any spool it used. */
const refreshAfterPrint = (queryClient: QueryClient, workspaceId: string) =>
  Promise.all(
    [
      queryKeys.spools(workspaceId),
      queryKeys.histories(workspaceId),
      queryKeys.waitingPrints(workspaceId),
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );

/** Records a print and takes what it used off its spools. */
export function useRecordPrint(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (print: NewPrint) =>
      apiRequest<unknown>(`/workspaces/${workspaceId}/prints`, 'log print', {
        method: 'POST',
        body: print,
      }),
    onSettled: () => refreshAfterPrint(queryClient, workspaceId),
  });
}

export interface SpoolAssignment {
  printId: string;
  slot: number;
  spoolId: string;
  /** The spool it is on now; leave out for one that needs a spool. */
  fromSpoolId?: string;
  /** Grams that stay on that spool. */
  keepWeightG?: number;
}

/** Says which spool part of a print used. A spool it leaves gets its grams back. */
export function useAssignSpool(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ printId, slot, ...body }: SpoolAssignment) =>
      apiRequest<unknown>(
        `/workspaces/${workspaceId}/prints/${encodeURIComponent(printId)}/slots/${slot}/spool`,
        'move print to a spool',
        { method: 'PUT', body },
      ),
    // Also after a failure: someone else may have chosen first.
    onSettled: () => refreshAfterPrint(queryClient, workspaceId),
  });
}
