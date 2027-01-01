import { useQueries } from '@tanstack/react-query';
import { fetchModel, useModelUploads } from '../../api/models';
import { useSaveBeds } from '../../api/projects';
import { queryKeys } from '../../api/queryKeys';
import type { ProjectFile } from '../../api/types';
import { isUnread } from './needs';
import { read3mf } from './reading/threeMf';
import type { ParsedFile } from './reading/types';

/** The beds of each filament that was saved, in the same order, or `null` when the 3MF doesn't say. */
export function bedsFor(
  { bedCount, filaments }: Pick<ProjectFile, 'bedCount' | 'filaments'>,
  read: Pick<ParsedFile, 'bedCount' | 'filaments'>,
): number[][] | null {
  if (read.bedCount !== bedCount) return null;
  const found = filaments.map(({ index }, i) => {
    // Its color may have been corrected since, but not its place. After a color change it's there twice.
    const nth = filaments.slice(0, i).filter((other) => other.index === index).length;
    return read.filaments.filter((other) => other.index === index)[nth]?.onBeds;
  });
  return found.every((beds) => beds !== undefined) ? found : null;
}

export interface ReadBeds {
  /** The files, with what was found out. */
  files: ProjectFile[];
  /** The IDs of those being read now. */
  reading: ReadonlySet<string>;
  /** The IDs of those that were read, and don't say. */
  unsaid: ReadonlySet<string>;
}

/**
 * Finds out which bed needs what for files that were added before that was
 * read, from the stored 3MF. It's saved too, if the person may, so it's only
 * done once.
 */
export function useReadBeds(
  workspaceId: string,
  files: ProjectFile[],
  canChange: boolean,
): ReadBeds {
  const uploads = useModelUploads(workspaceId);
  const saveBeds = useSaveBeds(workspaceId);
  const unread = files.filter(
    (file) => isUnread(file) && (file.modelBytes !== undefined || uploads.has(file.id)),
  );
  const results = useQueries({
    queries: unread.map((file) => ({
      queryKey: queryKeys.beds(workspaceId, file.id),
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const content =
          uploads.get(file.id)?.content ?? (await fetchModel(workspaceId, file, signal));
        const beds = bedsFor(file, await read3mf(new File([content], file.name)));
        // It's shown either way. If it can't be saved, the next visit tries again.
        if (beds && canChange) void saveBeds(file, beds).catch(() => {});
        return beds;
      },
      staleTime: Infinity,
      retry: false,
    })),
  });

  const reading = new Set<string>();
  const unsaid = new Set<string>();
  const known = new Map<string, number[][]>();
  unread.forEach(({ id }, i) => {
    const { data, isPending } = results[i];
    if (isPending) reading.add(id);
    else if (data) known.set(id, data);
    else if (data === null) unsaid.add(id);
  });
  return {
    reading,
    unsaid,
    files: files.map((file) => {
      const beds = known.get(file.id);
      if (beds?.length !== file.filaments.length) return file;
      const filaments = file.filaments.map((filament, i) => ({ ...filament, onBeds: beds[i] }));
      return { ...file, filaments };
    }),
  };
}
