import { useEffect } from 'react';
import { focusManager, useQueryClient, type InvalidateQueryFilters } from '@tanstack/react-query';
import { isOwnRequest } from '../api/ownRequests';
import { queryKeys } from '../api/queryKeys';
import type { LiveUpdate } from '../api/types';
import { listenToOwnChannel } from '../lib/liveChannel';

/** Messages this close together are read as one. */
const GATHER_MS = 2_000;

/** What a page may show that this message makes out of date. */
function outdatedBy(update: LiveUpdate): InvalidateQueryFilters[] {
  const { workspaceId } = update;
  if (update.type === 'notification.changed') {
    return [{ queryKey: queryKeys.notifications(workspaceId) }];
  }

  if (update.type === 'project.changed') {
    return [
      { queryKey: queryKeys.projects(workspaceId), exact: true },
      { queryKey: queryKeys.project(workspaceId, update.projectId) },
    ];
  }
  // From a newer backend than this page.
  if (!('spoolIds' in update)) return [];

  const { spoolIds } = update;
  const spools = spoolIds.map((id) => ({ queryKey: queryKeys.spool(workspaceId, id) }));
  const histories = spoolIds.map((id) => ({ queryKey: queryKeys.usageEvents(workspaceId, id) }));
  // Exact, because every spool's own key starts with the list's.
  const list = { queryKey: queryKeys.spools(workspaceId), exact: true };

  switch (update.type) {
    case 'spool.changed':
      return [list, ...spools, ...histories];
    case 'printer.changed':
      return [
        { queryKey: queryKeys.printers(workspaceId) },
        ...(spoolIds.length > 0 ? [list, ...spools] : []),
      ];
    case 'print.changed':
      return [
        ...(spoolIds.length > 0 ? [list, ...spools, ...histories] : []),
        ...(update.waitingChanged ? [{ queryKey: queryKeys.waitingPrints(workspaceId) }] : []),
      ];
    default:
      return [];
  }
}

/** Everything that live updates are about, in any workspace. */
const LIVE = ['spools', 'usageEvents', 'printers', 'waitingPrints', 'projects', 'notifications'];

/**
 * Keeps what's on screen up to date while someone is signed in. A message only
 * says what changed: what the page shows of it is read again, and the rest is
 * marked so it's read when a page needs it.
 */
export function useLiveUpdates() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const eventsUrl = import.meta.env.VITE_EVENTS_URL;
    if (!eventsUrl) return;

    let gathered: LiveUpdate[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = (filters: InvalidateQueryFilters[]) => {
      // In a hidden tab only mark it: coming back to the tab reads it, once.
      const refetchType = focusManager.isFocused() ? 'active' : 'none';
      const unique = new Map(filters.map((filter) => [JSON.stringify(filter), filter]));
      for (const filter of unique.values()) {
        void queryClient.invalidateQueries({ ...filter, refetchType });
      }
    };

    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      // Only now, because a change can be heard about before its own request is answered.
      // No request says which notifications it led to, so those are never skipped.
      const others = gathered.filter(
        ({ type, requestId }) => type === 'notification.changed' || !isOwnRequest(requestId),
      );
      gathered = [];
      refresh(others.flatMap(outdatedBy));
    };

    const stop = listenToOwnChannel(eventsUrl, {
      onMessage: (message) => {
        gathered.push(message as LiveUpdate);
        if (!focusManager.isFocused()) flush();
        else timer ??= setTimeout(flush, GATHER_MS);
      },
      onCatchUp: () => refresh(LIVE.map((key) => ({ queryKey: [key] }))),
    });

    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [queryClient]);
}
