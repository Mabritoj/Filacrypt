import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from './client';
import { queryKeys, refetchOnReturn } from './queryKeys';
import type { Connection } from './types';

const path = (workspaceId: string, id?: string) =>
  `/workspaces/${workspaceId}/connections${id ? `/${id}` : ''}`;

/** The other programs that may report to this workspace, oldest first. */
export function useConnections(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.connections(workspaceId),
    queryFn: async () => {
      const { connections } = await apiRequest<{ connections: Connection[] }>(
        path(workspaceId),
        'fetch connections',
      );
      return connections;
    },
    ...refetchOnReturn,
    enabled: !!workspaceId,
  });
}

/** Adds one. Its result is the only time anyone gets to see its key. */
export function useCreateConnection(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      apiRequest<{ connection: Connection; key: string }>(path(workspaceId), 'add connection', {
        method: 'POST',
        body: { name },
      }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.connections(workspaceId) }),
    // Don't keep the key around.
    gcTime: 0,
  });
}

export interface PrinterChoice {
  connectionId: string;
  /** The connection's ID for its printer. */
  id: string;
  /** Our printer; `null` leaves it out. */
  printerId: string | null;
}

/** Says which of our printers a connection's printer is. */
export function useMatchPrinter(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ connectionId, ...printer }: PrinterChoice) =>
      apiRequest(path(workspaceId, connectionId), 'match printer', {
        method: 'PATCH',
        body: { printers: [printer] },
      }),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.connections(workspaceId) }),
        // Leaving a printer out also clears its prints that need a spool.
        queryClient.invalidateQueries({ queryKey: queryKeys.waitingPrints(workspaceId) }),
      ]),
  });
}

export function useDeleteConnection(workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest(path(workspaceId, id), 'disconnect', { method: 'DELETE' }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.connections(workspaceId) }),
  });
}

/**
 * Everything the other program needs, as one piece of text to paste there:
 * base64url of `{"api", "workspaceId", "key"}`.
 */
export function toConnectionCode(workspaceId: string, key: string): string {
  const code = btoa(JSON.stringify({ api: import.meta.env.VITE_API_URL, workspaceId, key }));
  return code.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
