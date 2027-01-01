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

/** Where the colors of a model come from, for the line below it. */
export function colorsText(
  file: Pick<ProjectFile, 'filaments'>,
  needs: Pick<AllocatedNeed, 'key' | 'uses'>[],
): string {
  const parts = modelParts(file, needs);
  const shown = needs.filter(({ key }) => parts.has(key));
  const chosen = shown.filter(({ uses }) => uses.some(({ spool }) => spool.colorHex));
  if (chosen.length === 0) return 'These are the colors in the file. Choose spools to see theirs.';
  return chosen.length === shown.length
    ? 'These are the colors of your spools.'
    : 'These are the colors of your spools. Parts without a spool have the color in the file.';
}
