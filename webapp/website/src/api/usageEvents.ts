import { useQuery } from '@tanstack/react-query';
import { apiRequest } from './client';
import { queryKeys } from './queryKeys';
import type { UsageEvent } from './types';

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
    enabled: !!workspaceId && !!spoolId,
  });
}
