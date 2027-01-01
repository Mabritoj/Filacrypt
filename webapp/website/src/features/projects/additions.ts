import type { NewProjectFile, ProjectFileChange } from '../../api/projects';
import type { Bed, FileFilament, ProjectFile } from '../../api/types';
import { LIMITS } from '../../utils/limits';
import { bedNumber, withCopies } from './needs';
import type { ParsedFile } from './reading/types';

/** A file that was read, with its picture made small enough to save. */
export interface ReadFile extends Omit<ParsedFile, 'picture'> {
  picture?: string;
  /** The 3MF itself, which has the shapes. */
  model?: Blob;
}

/** Something about the new files that only the person knows. */
export type Question =
  /** A file, or a sliced file of another one, with this name is there already. */
  | { kind: 'again'; id: string; name: string; add: number; fileId: string; isBed: boolean }
  /** A sliced file looks like it was made from a model. */
  | { kind: 'belongs'; id: string; name: string; sliced: Ref; model: Ref; modelName: string };

/** A file that is being added, by its place in the list, or one that is in the project. */
type Ref = number | string;

/** A name without its ending, to compare: "Lamp_0.2mm_PLA.bgcode" is "lamp_0.2mm_pla". */
const stem = (name: string) =>
  name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .trim();

const isSameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const indexes = ({ filaments }: Pick<ReadFile, 'filaments'>) =>
  new Set(filaments.map(({ index }) => index));

/** The filaments a sliced file uses that a model doesn't have, by their place in the slicer. */
export function unknownFilaments(
  sliced: Pick<ReadFile, 'filaments'>,
  model: Pick<ReadFile, 'filaments'>,
): number[] {
  const known = indexes(model);
  return [...indexes(sliced)].filter((index) => !known.has(index));
}

/** What to ask about files before they are added. Nothing is assumed about what belongs together. */
export function questionsAbout(read: ReadFile[], files: ProjectFile[]): Question[] {
  const questions: Question[] = [];
  const isAsked = new Set<Ref>();
  // One that a new version may take the place of gets nothing new itself.
  const staying = files.filter(
    ({ name, kind }) => !read.some((file) => file.kind === kind && isSameName(file.name, name)),
  );

  for (const [add, file] of read.entries()) {
    const same = files.find(({ name, kind }) => kind === file.kind && isSameName(name, file.name));
    const withBed =
      file.kind === 'sliced'
        ? staying.find(
            (other) =>
              other.kind === 'model' &&
              other.beds.some(({ name }) => isSameName(name, file.name)) &&
              unknownFilaments(file, other).length === 0,
          )
        : undefined;
    const there = same ?? withBed;
    if (!there) continue;
    isAsked.add(add);
    questions.push({
      kind: 'again',
      id: `again-${add}`,
      name: file.name,
      add,
      fileId: there.id,
      isBed: !same,
    });
  }

  const sliced: { ref: Ref; file: Pick<ReadFile, 'name' | 'filaments'>; isNew: boolean }[] = [
    ...read.map((file, ref) => ({ ref, file, isNew: true })),
    ...files.map((file) => ({ ref: file.id, file, isNew: false })),
  ].filter(({ ref, file }) => file.kind === 'sliced' && !isAsked.has(ref));
  const models = [
    ...read.map((file, ref) => ({ ref: ref as Ref, file, room: file.bedCount, isNew: true })),
    ...staying.map((file) => ({
      ref: file.id as Ref,
      file,
      room: file.bedCount - file.beds.length,
      isNew: false,
    })),
  ].filter(({ file }) => file.kind === 'model');

  for (const { ref, file, isNew } of sliced) {
    const model = models
      .filter(
        (candidate) =>
          // Two that were there already were asked about when they were added.
          (isNew || candidate.isNew) &&
          candidate.room > 0 &&
          stem(file.name).startsWith(stem(candidate.file.name)) &&
          unknownFilaments(file, candidate.file).length === 0,
      )
      // "lamp-shade" before "lamp".
      .sort((a, b) => stem(b.file.name).length - stem(a.file.name).length)[0];
    if (!model) continue;
    model.room -= 1;
    questions.push({
      kind: 'belongs',
      id: `belongs-${ref}`,
      name: file.name,
      sliced: ref,
      model: model.ref,
      modelName: model.file.name,
    });
  }
  return questions;
}

const cut = (text: string, length: number) => text.trim().slice(0, length).trim();

/** What a sliced file says about its bed. */
export function bedOf({ name, filaments }: ReadFile, printed = 0): Bed {
  return {
    name: cut(name, LIMITS.fileName),
    grams: filaments.flatMap(({ index, grams }) =>
      grams ? [{ index, grams: Math.min(grams, LIMITS.weightG) }] : [],
    ),
    printed,
  };
}

/** A file as the API takes it: only what fits its limits. */
function toNewFile(file: ReadFile): NewProjectFile {
  // Far more than a slicer has. Which bed needs what would no longer be right.
  const isCut = file.bedCount > LIMITS.beds;
  return {
    name: cut(file.name, LIMITS.fileName),
    kind: file.kind,
    bedCount: Math.min(file.bedCount, LIMITS.beds),
    filaments: file.filaments
      .slice(0, LIMITS.fileFilaments)
      .map(({ index, colorHex, materialType, isStarterColor, parts, onBeds }) => ({
        index,
        colorHex,
        materialType,
        isStarterColor,
        parts: parts
          .map((part) => cut(part, LIMITS.name))
          .filter(Boolean)
          .slice(0, LIMITS.filamentParts),
        onBeds: isCut ? undefined : onBeds,
      })),
    beds: file.kind === 'sliced' ? [bedOf(file)] : [],
    copies: 1,
    printed: 0,
    picture: file.picture,
    replaces: [],
  };
}

/** What was said about the starter colors of a file still holds for its next version. */
const keepColors = (filaments: FileFilament[], before: FileFilament[]): FileFilament[] =>
  filaments.map((filament) => {
    const known = before.filter(({ index }) => index === filament.index);
    return filament.isStarterColor && known.length === 1 && !known[0].isStarterColor
      ? { ...filament, colorHex: known[0].colorHex, isStarterColor: undefined }
      : filament;
  });

/** Puts a bed in a list, in the place of the one with its name. */
export const withBed = (beds: Bed[], bed: Bed): Bed[] =>
  beds.some(({ name }) => isSameName(name, bed.name))
    ? beds.map((other) => {
        if (!isSameName(other.name, bed.name)) return other;
        const number = bed.number ?? other.number;
        return { ...bed, printed: other.printed, ...(number && { number }) };
      })
    : [...beds, bed];

/** What to add and change, given which questions were answered with yes. `models` go with `add`. */
export function planChanges(
  read: ReadFile[],
  files: ProjectFile[],
  questions: Question[],
  yes: ReadonlySet<string>,
): { add: NewProjectFile[]; models: (Blob | undefined)[]; change: ProjectFileChange[] } {
  const additions = read.map(toNewFile);
  const isPartOfAnother = new Set<number>();
  const beds = new Map<string, Bed[]>();
  const fileWith = (id: string) => files.find((file) => file.id === id)!;
  const addBed = (fileId: string, bed: Bed) =>
    beds.set(fileId, withBed(beds.get(fileId) ?? fileWith(fileId).beds, bed));

  for (const question of questions) {
    if (!yes.has(question.id)) continue;

    if (question.kind === 'again') {
      const { add, fileId, isBed } = question;
      if (isBed) {
        addBed(fileId, bedOf(read[add]));
        isPartOfAnother.add(add);
        continue;
      }
      const before = fileWith(fileId);
      const addition = additions[add];
      addition.replaces.push(fileId);
      addition.copies = before.copies;
      if (addition.bedCount === before.bedCount) addition.bedCopies = before.bedCopies;
      addition.filaments = keepColors(addition.filaments, before.filaments);
      // Another version of a model has to be sliced again. A sliced file is the same print.
      if (addition.kind === 'sliced' && before.beds[0]) {
        addition.beds = [{ ...addition.beds[0], printed: before.beds[0].printed }];
      }
      continue;
    }

    const { sliced, model } = question;
    const bed = typeof sliced === 'number' ? bedOf(read[sliced]) : fileWith(sliced).beds[0];
    if (typeof sliced === 'number') isPartOfAnother.add(sliced);
    if (typeof model === 'string') {
      addBed(model, bed);
      continue;
    }
    const addition = additions[model];
    addition.beds = withBed(addition.beds, bed);
    if (typeof sliced === 'number') {
      addition.picture ??= read[sliced].picture;
    } else {
      addition.picture ??= fileWith(sliced).picture;
      addition.replaces.push(sliced);
      const number = bedNumber(addition, bed);
      Object.assign(
        addition,
        withCopies(addition, number ? [number] : [], fileWith(sliced).copies),
      );
    }
  }

  const isAdded = (_file: unknown, i: number) => !isPartOfAnother.has(i);
  return {
    add: additions.filter(isAdded),
    models: read.map(({ model }) => model).filter(isAdded),
    change: [...beds].map(([id, list]) => ({ id, beds: list })),
  };
}
