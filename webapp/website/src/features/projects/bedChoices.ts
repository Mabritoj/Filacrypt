import type { NewProjectFile, ProjectFileChange } from '../../api/projects';
import type { Bed, ProjectFile } from '../../api/types';
import { bedNumber, bedNumbers } from './needs';

interface Changes {
  add: NewProjectFile[];
  change: ProjectFileChange[];
}

/** One bed of a model that a sliced file can be. */
export interface BedOption {
  number: number;
  /** How many filaments it uses, when that's known. */
  filaments?: number;
  /** The sliced file it has now. */
  replaces?: string;
}

/** A sliced file that can't be put with a bed without asking. */
export interface BedChoice {
  id: string;
  name: string;
  modelName: string;
  /** The model, if it's in the project already. Otherwise its place among the ones that are added. */
  model: { fileId: string } | { place: number };
  options: BedOption[];
  /** The bed that its name or its filaments say. */
  likely?: number;
}

type Model = Pick<ProjectFile, 'name' | 'bedCount' | 'filaments' | 'beds'>;

/** A model that gets sliced files, and which ones are new to it. */
interface Target {
  key: string;
  ref: BedChoice['model'];
  model: Model;
  added: Bed[];
}

const idOf = ({ key }: Target, { name }: Bed) => `bed-${key}-${name}`;

/** The models with several beds that get sliced files. With one bed there's nothing to choose. */
function targetsOf({ add, change }: Changes, files: ProjectFile[]): Target[] {
  return [
    ...add.map((file, i) => ({
      key: `${i}`,
      ref: { place: i },
      model: file,
      added: file.beds,
    })),
    ...change.flatMap(({ id, beds }) => {
      const file = files.find((other) => other.id === id);
      if (!file || !beds) return [];
      const added = beds.filter((bed) => !file.beds.includes(bed));
      return [{ key: id, ref: { fileId: id }, model: { ...file, beds }, added }];
    }),
  ].filter(({ model }) => model.bedCount > 1);
}

/**
 * What to ask about the beds of sliced files: when neither the name nor the
 * filaments say which one it is, or when that bed has another sliced file.
 * `unsure` has the names of those to ask about in any case.
 */
export function bedChoices(
  changes: Changes,
  files: ProjectFile[],
  unsure: ReadonlySet<string> = new Set(),
): BedChoice[] {
  return targetsOf(changes, files).flatMap((target) => {
    const { model, added } = target;
    const numberOf = (bed: Bed) => bedNumber(model, bed);
    const isAsked = (bed: Bed) => {
      const number = numberOf(bed);
      return (
        unsure.has(bed.name) ||
        number === undefined ||
        model.beds.some((other) => other !== bed && numberOf(other) === number)
      );
    };
    const asked = added.filter(isAsked);
    const settled = added.filter((bed) => !asked.includes(bed)).map(numberOf);
    const before = model.beds.filter((bed) => !added.includes(bed));
    const isBedKnown = model.filaments.every(({ onBeds }) => onBeds);

    const options = bedNumbers(model.bedCount)
      .filter((number) => !settled.includes(number))
      .map((number): BedOption => {
        const replaces = before.find((bed) => numberOf(bed) === number)?.name;
        const own = model.filaments.filter(({ onBeds }) => onBeds?.includes(number));
        return {
          number,
          ...(isBedKnown && { filaments: own.length }),
          ...(replaces && { replaces }),
        };
      });
    return asked.map((bed) => ({
      id: idOf(target, bed),
      name: bed.name,
      modelName: model.name,
      model: target.ref,
      options,
      likely: numberOf(bed),
    }));
  });
}

/** The bed of each choice: what was answered, or else the likely one or the only one left. */
export function chosenBeds(
  choices: BedChoice[],
  answers: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> {
  const chosen = new Map<string, number>();
  for (const { id } of choices) {
    const answer = answers.get(id);
    if (answer !== undefined) chosen.set(id, answer);
  }
  for (const { id, modelName, options, likely } of choices) {
    if (chosen.has(id)) continue;
    const isTaken = (number: number) =>
      choices.some((other) => other.modelName === modelName && chosen.get(other.id) === number);
    const free = options.filter(({ number, replaces }) => !replaces && !isTaken(number));
    if (likely && !isTaken(likely)) chosen.set(id, likely);
    else if (free.length === 1) chosen.set(id, free[0].number);
  }
  return chosen;
}

/** Answers one choice. Another file that had this bed has to choose again. */
export function answerBed(
  choices: BedChoice[],
  answers: ReadonlyMap<string, number>,
  id: string,
  number: number,
): ReadonlyMap<string, number> {
  const { modelName } = choices.find((choice) => choice.id === id)!;
  const next = new Map(answers);
  for (const other of choices) {
    if (other.modelName === modelName && next.get(other.id) === number) next.delete(other.id);
  }
  return next.set(id, number);
}

/** Saves which bed each new sliced file is, in the place of the one that bed had. */
export function placeBeds<T extends Changes>(
  changes: T,
  files: ProjectFile[],
  chosen: ReadonlyMap<string, number>,
): T {
  const placed = new Map(
    targetsOf(changes, files).map((target) => {
      const { key, model, added } = target;
      const numbers = new Map(
        model.beds.map((bed) => [bed, chosen.get(idOf(target, bed)) ?? bedNumber(model, bed)]),
      );
      const beds = model.beds.flatMap((bed) => {
        const number = numbers.get(bed);
        if (number === undefined) return [bed];
        const isNew = added.includes(bed);
        const same = model.beds.filter((other) => other !== bed && numbers.get(other) === number);
        if (!isNew) return same.some((other) => added.includes(other)) ? [] : [bed];
        // Another version of the same bed: what is printed of it stays printed.
        return [{ ...bed, number, printed: same[0]?.printed ?? bed.printed }];
      });
      return [key, beds];
    }),
  );
  return {
    ...changes,
    add: changes.add.map((file, i) => ({ ...file, beds: placed.get(`${i}`) ?? file.beds })),
    change: changes.change.map((one) => {
      const beds = placed.get(one.id);
      return beds ? { ...one, beds } : one;
    }),
  };
}
