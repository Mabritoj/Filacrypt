import type { Bed, FileFilament, ProjectFile, ProjectWithFiles } from './index.js';

/**
 * What is still to print of a project, and how much filament that takes.
 *
 * The website works this out for its own pages (features/projects/needs.ts),
 * so that they change at once when someone counts a print. The rules are the
 * same, and handlers/__tests__/project-needs.test.ts compares the two.
 */

/** One filament of a project: everything of the same color and material, over all files. */
export interface FilamentNeed {
  colorHex?: string;
  materialType?: string;
  /** Its color is one the slicer filled in. */
  isStarterColor?: boolean;
  /** The parts printed with it, or the files when they don't name any. */
  parts: string[];
  /** For everything that is still to print and says how much. */
  grams: number;
  /** How many prints that is. */
  prints: number;
  /** What is still to print and doesn't say how much. */
  uncounted: string[];
  /** The spools chosen for it. */
  spoolIds: string[];
}

/** One thing in a file that is printed on its own: a sliced bed, or the beds that aren't sliced yet. */
interface PrintUnit {
  /** None for what isn't sliced yet. */
  bed?: Bed;
  name: string;
  /** Which beds of its file these are, from 1. None when that isn't known. */
  numbers: number[];
  copies: number;
  printed: number;
}

const BED_IN_NAME = /_bed(\d+)\.[^.]+$/i;

const bedNumbers = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

/** How often beds of a file are printed, by their numbers: the most, when they aren't the same. */
const copiesOf = ({ copies, bedCopies }: ProjectFile, beds: number[]): number =>
  bedCopies && beds.length > 0 ? Math.max(...beds.map((bed) => bedCopies[bed - 1])) : copies;

/** Whether a bed uses a place in the slicer, before or after a color change. */
const isOn = (filaments: FileFilament[], index: number, bed: number) =>
  filaments.some((other) => other.index === index && other.onBeds?.includes(bed));

/** Which bed of its model a sliced file is: what was saved, what its name says, or the only one with the same filaments. */
function bedNumber({ bedCount, filaments }: ProjectFile, bed: Bed): number | undefined {
  if (bedCount === 1) return 1;
  const named = Number(BED_IN_NAME.exec(bed.name)?.[1]);
  const known = bed.number ?? (named >= 1 && named <= bedCount ? named : undefined);
  if (known) return known;

  const uses = new Set(bed.grams.map(({ index }) => index));
  if (uses.size === 0 || filaments.some(({ onBeds }) => !onBeds)) return undefined;
  const like = bedNumbers(bedCount).filter((number) => filaments.every(({ index }) => uses.has(index) === isOn(filaments, index, number)));
  return like.length === 1 ? like[0] : undefined;
}

/** The beds of a file that aren't sliced: none when it can't be said which ones those are. */
function unslicedBeds(file: ProjectFile): number[] {
  const sliced = file.beds.map((bed) => bedNumber(file, bed));
  if (sliced.includes(undefined) || new Set(sliced).size < sliced.length) return [];
  return bedNumbers(file.bedCount).filter((number) => !sliced.includes(number));
}

function printUnits(file: ProjectFile): PrintUnit[] {
  const countsOf = (numbers: number[], printed: number) => {
    const copies = copiesOf(file, numbers);
    return { numbers, copies, printed: Math.min(printed, copies) };
  };
  const units: PrintUnit[] = file.beds.map((bed) => {
    const number = bedNumber(file, bed);
    return { bed, name: bed.name, ...countsOf(number ? [number] : [], bed.printed) };
  });
  const unsliced = file.bedCount - file.beds.length;
  if (unsliced > 0) {
    const name = file.beds.length === 0 ? file.name : `${unsliced} ${unsliced === 1 ? 'bed' : 'beds'} of ${file.name}`;
    units.push({ name, ...countsOf(unslicedBeds(file), file.printed) });
  }
  return units;
}

/** Every file and bed of a project, with how many of its copies are printed. */
export const printProgress = ({ files }: ProjectWithFiles): { name: string; copies: number; printed: number }[] =>
  files.flatMap(printUnits).map(({ name, copies, printed }) => ({ name, copies, printed }));

/** What makes two filaments the same one here: how they look and what they are. */
const keyOf = ({ colorHex = '', materialType = '', isStarterColor }: Pick<FilamentNeed, 'colorHex' | 'materialType' | 'isStarterColor'>) =>
  `${colorHex} ${materialType}${isStarterColor ? ' starter' : ''}`;

const unique = (names: string[]) => [...new Set(names)];

/** What a project needs, one entry for each filament, in the order its files name them. */
export function projectNeeds({ files, choices }: ProjectWithFiles): FilamentNeed[] {
  const needs = new Map<string, FilamentNeed>();

  for (const file of files) {
    for (const filament of file.filaments) {
      const { index, colorHex, materialType, isStarterColor, parts } = filament;
      // With a color change partway, the file has the grams of both together.
      const isShared = file.filaments.filter((other) => other.index === index).length > 1;
      const uncounted: string[] = [];
      let prints = 0;
      let grams = 0;
      let isUsed = false;

      for (const { bed, name, numbers, copies, printed } of printUnits(file)) {
        const each = bed?.grams.find((used) => used.index === index)?.grams;
        // Grams for the others and none for this one: this bed doesn't use it.
        if (bed && bed.grams.length > 0 && each === undefined) continue;
        // And none of the beds that aren't sliced do.
        const own = numbers.filter((number) => filament.onBeds?.includes(number) ?? true);
        if (!bed && numbers.length > 0 && own.length === 0) continue;
        isUsed = true;
        // Some of the beds that aren't sliced may be printed less often than others.
        const left = (bed ? copies : copiesOf(file, own)) - printed;
        if (left <= 0) continue;
        if (each === undefined || isShared) uncounted.push(name);
        else {
          prints += left;
          grams += left * each;
        }
      }
      // Every bed is sliced, and none of them uses it after all.
      if (!isUsed) continue;

      const key = keyOf(filament);
      const need = needs.get(key);
      needs.set(key, {
        ...(colorHex ? { colorHex } : {}),
        ...(materialType ? { materialType } : {}),
        ...(isStarterColor ? { isStarterColor } : {}),
        parts: unique([...(need?.parts ?? []), ...(parts.length > 0 ? parts : [file.name])]),
        grams: (need?.grams ?? 0) + grams,
        prints: (need?.prints ?? 0) + prints,
        uncounted: unique([...(need?.uncounted ?? []), ...uncounted]),
        spoolIds: choices.find((choice) => keyOf(choice) === key)?.spoolIds ?? [],
      });
    }
  }
  return [...needs.values()];
}
