import type { FilamentIdentity } from '../../api/projects';
import type { MaterialType, Project, ProjectFile } from '../../api/types';
import { colorName } from '../../utils/color';

/** Something to print, as often as is still to do. */
export interface Print {
  /** The sliced file's name. */
  name: string;
  grams: number;
}

/** One filament of a project: everything of the same color and material, over all files. */
export interface FilamentNeed {
  key: string;
  colorHex?: string;
  materialType?: MaterialType;
  /** Its color is one the slicer filled in. */
  isStarterColor?: boolean;
  /** The parts printed with it, or the files when they don't name any. */
  parts: string[];
  /** What is still to print and says how much, one for each copy. */
  prints: Print[];
  grams: number;
  /** What is still to print and doesn't say how much. */
  uncounted: string[];
  /** The spools chosen for it. */
  spoolIds: string[];
}

/** One thing in a file that is printed on its own: a bed, or the beds that aren't sliced yet. */
export interface PrintUnit {
  /** Its place in the file's `beds`; none for what isn't sliced yet. */
  bed?: number;
  name: string;
  printed: number;
}

/** What a file is printed as. A bed without a sliced file can still be marked as printed. */
export function printUnits(file: ProjectFile): PrintUnit[] {
  const units: PrintUnit[] = file.beds.map(({ name, printed }, bed) => ({ bed, name, printed }));
  const unsliced = file.bedCount - file.beds.length;
  if (unsliced > 0) {
    const name =
      file.beds.length === 0
        ? file.name
        : `${unsliced} ${unsliced === 1 ? 'bed' : 'beds'} of ${file.name}`;
    units.push({ name, printed: file.printed });
  }
  return units;
}

/** What makes two filaments the same one here: how they look and what they are. */
export const filamentKey = (filament: {
  colorHex?: string;
  materialType?: string;
  isStarterColor?: boolean;
}) =>
  `${filament.colorHex ?? ''} ${filament.materialType ?? ''}${filament.isStarterColor ? ' starter' : ''}`;

/** Which filament a change is for, as the API takes it. */
export const identityOf = ({
  colorHex,
  materialType,
  isStarterColor,
}: Pick<FilamentNeed, 'colorHex' | 'materialType' | 'isStarterColor'>): FilamentIdentity => ({
  colorHex: colorHex ?? null,
  materialType: materialType ?? null,
  ...(isStarterColor && { isStarterColor }),
});

/** "Black PLA", or what is known of it. */
export function filamentName({
  colorHex,
  materialType,
}: Pick<FilamentNeed, 'colorHex' | 'materialType'>): string {
  if (colorHex) return `${colorName(colorHex)} ${materialType ?? 'filament'}`;
  return materialType ?? 'Any filament';
}

/** What a project needs, one entry for each filament, in the order its files name them. */
export function filamentNeeds({ files, choices }: Project): FilamentNeed[] {
  const needs = new Map<string, FilamentNeed>();

  for (const file of files) {
    for (const filament of file.filaments) {
      const { index, colorHex, materialType, isStarterColor, parts } = filament;
      // With a color change partway, the file has the grams of both together.
      const isShared = file.filaments.filter((other) => other.index === index).length > 1;
      const prints: Print[] = [];
      const uncounted: string[] = [];
      let isUsed = false;

      for (const { bed, name, printed } of printUnits(file)) {
        const known = bed === undefined ? undefined : file.beds[bed].grams;
        const grams = known?.find((used) => used.index === index)?.grams;
        // Grams for the others and none for this one: this bed doesn't use it.
        if (known && known.length > 0 && grams === undefined) continue;
        isUsed = true;
        const left = file.copies - printed;
        if (left <= 0) continue;
        if (grams === undefined || isShared) uncounted.push(name);
        else prints.push(...Array.from({ length: left }, () => ({ name, grams })));
      }
      // Every bed is sliced, and none of them uses it after all.
      if (!isUsed) continue;

      const key = filamentKey(filament);
      const need = needs.get(key) ?? {
        key,
        colorHex,
        materialType,
        ...(isStarterColor && { isStarterColor }),
        parts: [],
        prints: [],
        grams: 0,
        uncounted: [],
        spoolIds: choices.find((choice) => filamentKey(choice) === key)?.spoolIds ?? [],
      };
      const unique = (names: string[]) => [...new Set(names)];
      needs.set(key, {
        ...need,
        parts: unique([...need.parts, ...(parts.length > 0 ? parts : [file.name])]),
        prints: [...need.prints, ...prints],
        grams: need.grams + prints.reduce((sum, print) => sum + print.grams, 0),
        uncounted: unique([...need.uncounted, ...uncounted]),
      });
    }
  }
  return [...needs.values()];
}
