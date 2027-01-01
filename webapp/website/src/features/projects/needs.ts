import type { FilamentIdentity } from '../../api/projects';
import type { Bed, FileFilament, MaterialType, Project, ProjectFile } from '../../api/types';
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
  /** Which beds of its file these are, from 1. None when that isn't known. */
  numbers: number[];
  copies: number;
  printed: number;
}

type Copied = Pick<ProjectFile, 'bedCount' | 'copies' | 'bedCopies'>;

/** How often beds of a file are printed, by their numbers: the most, when they aren't the same. */
export const copiesOf = ({ copies, bedCopies }: Copied, beds: number[]): number =>
  bedCopies && beds.length > 0 ? Math.max(...beds.map((bed) => bedCopies[bed - 1])) : copies;

/** What changes when beds of a file are printed this often. Without numbers, it's for every bed that isn't known. */
export function withCopies(
  file: Copied & Pick<ProjectFile, 'filaments' | 'beds'>,
  beds: number[],
  copies: number,
): Pick<ProjectFile, 'copies' | 'bedCopies'> {
  if (file.bedCount === 1) return { copies };
  const known = file.beds.flatMap((bed) => bedNumber(file, bed) ?? []);
  const isMeant = (bed: number) => (beds.length > 0 ? beds.includes(bed) : !known.includes(bed));
  return {
    copies: beds.length > 0 ? file.copies : copies,
    bedCopies: bedNumbers(file.bedCount).map((bed) =>
      isMeant(bed) ? copies : copiesOf(file, [bed]),
    ),
  };
}

/** What a file is printed as. A bed without a sliced file can still be marked as printed. */
export function printUnits(file: ProjectFile): PrintUnit[] {
  const unitOf = (numbers: number[], printed: number) => {
    const copies = copiesOf(file, numbers);
    return { numbers, copies, printed: Math.min(printed, copies) };
  };
  const units: PrintUnit[] = file.beds.map((bed, i) => {
    const number = bedNumber(file, bed);
    return { bed: i, name: bed.name, ...unitOf(number ? [number] : [], bed.printed) };
  });
  const unsliced = file.bedCount - file.beds.length;
  if (unsliced > 0) {
    const name =
      file.beds.length === 0
        ? file.name
        : `${unsliced} ${unsliced === 1 ? 'bed' : 'beds'} of ${file.name}`;
    units.push({ name, ...unitOf(unslicedBeds(file) ?? [], file.printed) });
  }
  return units;
}

const BED_IN_NAME = /_bed(\d+)\.[^.]+$/i;

/** The bed that the name of a sliced file says it is. */
export function bedInName(name: string, bedCount: number): number | undefined {
  const number = Number(BED_IN_NAME.exec(name)?.[1]);
  return number >= 1 && number <= bedCount ? number : undefined;
}

/**
 * Which bed of its model a sliced file is, from 1: what was saved with it. Or
 * else PrusaSlicer puts that in the name, or only one bed uses the same filaments.
 */
export function bedNumber(
  { bedCount, filaments }: Pick<ProjectFile, 'bedCount' | 'filaments'>,
  bed: Bed,
): number | undefined {
  if (bedCount === 1) return 1;
  const known = bed.number ?? bedInName(bed.name, bedCount);
  if (known) return known;

  const uses = new Set(bed.grams.map(({ index }) => index));
  if (uses.size === 0 || filaments.some(({ onBeds }) => !onBeds)) return undefined;
  const like = bedNumbers(bedCount).filter((number) =>
    filaments.every(({ index }) => uses.has(index) === isOn(filaments, index, number)),
  );
  return like.length === 1 ? like[0] : undefined;
}

export const bedNumbers = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

/** Whether a bed uses a place in the slicer, before or after a color change. */
const isOn = (filaments: FileFilament[], index: number, bed: number) =>
  filaments.some((other) => other.index === index && other.onBeds?.includes(bed));

/** The beds of a file that aren't sliced, from 1: nothing when it can't be said which ones those are. */
export function unslicedBeds(file: ProjectFile): number[] | undefined {
  if (file.beds.length >= file.bedCount) return [];
  const sliced = file.beds.map((bed) => bedNumber(file, bed));
  if (sliced.includes(undefined) || new Set(sliced).size < sliced.length) return undefined;
  return bedNumbers(file.bedCount).filter((number) => !sliced.includes(number));
}

/** Whether it still has to be found out which bed of a file needs what. */
export const isUnread = ({ bedCount, filaments }: ProjectFile) =>
  bedCount > 1 && filaments.some(({ onBeds }) => !onBeds);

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

      for (const { bed, name, numbers, copies, printed } of printUnits(file)) {
        const known = bed === undefined ? undefined : file.beds[bed].grams;
        const grams = known?.find((used) => used.index === index)?.grams;
        // Grams for the others and none for this one: this bed doesn't use it.
        if (known && known.length > 0 && grams === undefined) continue;
        // And none of the beds that aren't sliced do.
        const own = numbers.filter((number) => filament.onBeds?.includes(number) ?? true);
        if (bed === undefined && numbers.length > 0 && own.length === 0) continue;
        isUsed = true;
        // Some of the beds that aren't sliced may be printed less often than others.
        const left = (bed === undefined ? copiesOf(file, own) : copies) - printed;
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
