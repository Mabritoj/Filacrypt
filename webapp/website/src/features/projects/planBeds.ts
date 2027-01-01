import type { Project, ProjectFile, Spool } from '../../api/types';
import type { AllocatedNeed } from './allocate';
import { bedNumber, copiesOf, filamentKey, isUnread as hasUnreadBeds, unslicedBeds } from './needs';

/** One filament of a bed. */
export interface BedFilament {
  need: AllocatedNeed;
  /** What one print takes, when that's known. */
  grams?: number;
  /** The spools to print this bed with. */
  spools: Spool[];
  /** Spools are chosen, but they don't have enough for this bed. */
  isShort: boolean;
}

/** What to have in the printer for one bed. */
export interface BedPlan {
  key: string;
  fileId: string;
  /** Its place in the model, from 1, when that's known. */
  number?: number;
  /** The numbers of all the beds it is, as far as they are known. */
  numbers: number[];
  title: string;
  /** The name of its model, or of the file that was added sliced. */
  fileName: string;
  copies: number;
  printed: number;
  filaments: BedFilament[];
  /** Whether it has a sliced file. */
  isSliced: boolean;
  /** Several beds together, because it isn't known which of them needs what. */
  isMixed: boolean;
  /** Which bed of its file needs what isn't saved. */
  isUnread: boolean;
}

/** What each bed of a project needs, in the order its files and their beds come. */
export const planBeds = (files: Project['files'], needs: AllocatedNeed[]): BedPlan[] =>
  files.flatMap((file) => planFile(file, needs));

/** After every bed with a number. */
const LAST = 1000;

function planFile(file: ProjectFile, needs: AllocatedNeed[]): BedPlan[] {
  const { id, name, bedCount, filaments, beds } = file;
  const isSeveral = bedCount > 1;
  const isUnread = hasUnreadBeds(file);

  const printing = (numbers: number[], printed: number) => {
    const copies = copiesOf(file, numbers);
    return { fileId: id, fileName: name, numbers, copies, printed: Math.min(printed, copies) };
  };

  const sliced = beds.map((bed, i) => {
    const number = bedNumber(file, bed);
    const grams = new Map(bed.grams.map((used) => [used.index, used.grams]));
    const own = filaments.filter(({ index }) => grams.size === 0 || grams.has(index));
    // Before and after a color change have the same place in the slicer, but can be on other beds.
    const here = own.filter(({ onBeds }) => !onBeds || !number || onBeds.includes(number));
    const isMissing = own.some(({ index }) => !here.some((other) => other.index === index));
    return {
      ...printing(number ? [number] : [], bed.printed),
      number,
      isSliced: true,
      key: `${id} ${i}`,
      title: !isSeveral ? name : number ? `Bed ${number}` : bed.name,
      // What the sliced file says goes: the model may have changed since.
      filaments: filamentsOf(isMissing && grams.size > 0 ? own : here, needs, bed.name, grams),
      isMixed: false,
      isUnread: false,
    };
  });

  const left = unslicedBeds(file);
  const unsliced =
    left && !isUnread
      ? left.map((number) => ({
          ...printing([number], file.printed),
          number,
          isSliced: false,
          key: `${id} bed ${number}`,
          title: isSeveral ? `Bed ${number}` : name,
          filaments: filamentsOf(
            filaments.filter(({ onBeds }) => !onBeds || onBeds.includes(number)),
            needs,
          ),
          isMixed: false,
          isUnread: false,
        }))
      : bedCount > beds.length
        ? [
            {
              ...printing(left ?? [], file.printed),
              number: undefined,
              isSliced: false,
              key: `${id} rest`,
              title: restTitle(bedCount - beds.length, beds.length > 0),
              filaments: filamentsOf(filaments, needs),
              isMixed: true,
              isUnread,
            },
          ]
        : [];

  return [...sliced, ...unsliced]
    .filter((plan) => plan.filaments.length > 0)
    .sort((a, b) => (a.number ?? LAST) - (b.number ?? LAST));
}

const restTitle = (count: number, isRest: boolean) =>
  `${count}${isRest ? ' more' : ''} ${count === 1 ? 'bed' : 'beds'}`;

/** `print` is the name that its grams are counted under. */
function filamentsOf(
  filaments: ProjectFile['filaments'],
  needs: AllocatedNeed[],
  print?: string,
  grams?: Map<number, number>,
): BedFilament[] {
  const keys = new Set(filaments.map(filamentKey));
  return needs
    .filter(({ key }) => keys.has(key))
    .map((need) => {
      const own = filaments.filter((filament) => filamentKey(filament) === need.key);
      // With a color change partway, the file has the grams of both together.
      const amounts = own.map(({ index }) =>
        filaments.filter((other) => other.index === index).length > 1
          ? undefined
          : grams?.get(index),
      );
      const isKnown = amounts.every((amount) => amount !== undefined);
      const isShort = isKnown && need.uses.length > 0 && need.unmet.includes(print!);
      const forPrint = need.uses.filter(({ prints }) => prints.includes(print ?? ''));
      return {
        need,
        ...(isKnown && { grams: amounts.reduce((sum, amount) => sum + amount, 0) }),
        spools: (isKnown && (forPrint.length > 0 || isShort) ? forPrint : need.uses).map(
          ({ spool }) => spool,
        ),
        isShort,
      };
    });
}
