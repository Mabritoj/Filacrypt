import type { ProjectFile } from '../../../api/types';
import type { AllocatedNeed } from '../allocate';
import { filamentKey } from '../needs';

/**
 * The color of each filament in a file, by its place in the slicer: that of the
 * first spool chosen for it, or else the one in the file. After a color change
 * partway, the one it starts with counts.
 */
export function modelColors(
  { filaments }: Pick<ProjectFile, 'filaments'>,
  needs: Pick<AllocatedNeed, 'key' | 'uses'>[],
): Map<number, string> {
  const colors = new Map<number, string>();
  for (const filament of filaments) {
    const need = needs.find(({ key }) => key === filamentKey(filament));
    const color = need?.uses.find(({ spool }) => spool.colorHex)?.spool.colorHex;
    const shown = color ?? filament.colorHex;
    if (shown && !colors.has(filament.index)) colors.set(filament.index, shown);
  }
  return colors;
}

/** The filaments of a file that each need is about, by its key. */
export function modelParts(
  { filaments }: Pick<ProjectFile, 'filaments'>,
  needs: Pick<AllocatedNeed, 'key'>[],
): Map<string, number[]> {
  const parts = new Map<string, number[]>();
  for (const { key } of needs) {
    const own = filaments.filter((filament) => filamentKey(filament) === key);
    if (own.length > 0)
      parts.set(
        key,
        own.map(({ index }) => index),
      );
  }
  return parts;
}
