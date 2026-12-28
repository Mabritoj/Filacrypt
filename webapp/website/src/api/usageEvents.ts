import { useQuery } from '@tanstack/react-query';
import { apiRequest } from './client';
import { queryKeys, refetchOnReturn } from './queryKeys';
import type { UsageEvent } from './types';

/** A spool's history, oldest first. */
export function useUsageEvents(workspaceId: string, spoolId: string) {
  return useQuery({
    queryKey: queryKeys.usageEvents(workspaceId, spoolId),
    queryFn: async () => {
      const { usageEvents } = await apiRequest<{ usageEvents: UsageEvent[] }>(
        `/workspaces/${workspaceId}/spools/${spoolId}/usage`,
        'fetch usage events',
      );
      return usageEvents;
    },
    ...refetchOnReturn,
    enabled: !!workspaceId && !!spoolId,
  });
}
