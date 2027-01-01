import { useState } from 'react';
import { useStoreModel } from '../../api/models';
import { useChangeFiles, type NewProjectFile, type ProjectFileChange } from '../../api/projects';
import type { Project, ProjectFile } from '../../api/types';
import { answerBed, bedChoices, chosenBeds, placeBeds, type BedChoice } from './bedChoices';
import { bedOf, planChanges, questionsAbout, unknownFilaments, withBed } from './additions';
import type { Question, ReadFile } from './additions';
import { bedInName } from './needs';
import { shrinkPicture } from './picture';
import { listNames } from './projectText';
import { readPrintFile } from './reading/readPrintFile';
import { UnreadableFile } from './reading/types';

export interface Failure {
  name: string;
  message: string;
}

interface Changes {
  add: NewProjectFile[];
  /** The 3MF of each one in `add`, if it is one. */
  models: (Blob | undefined)[];
  change: ProjectFileChange[];
}

/** A model that isn't in the project yet, with the 3MF itself. */
export interface NewModel extends Pick<NewProjectFile, 'name' | 'filaments'> {
  content: Blob;
}

/** Files that were read, and wait for an answer. */
interface Waiting {
  failures: Failure[];
  questions: Question[];
  /** The questions answered with yes. */
  yes: ReadonlySet<string>;
  count: number;
  plan: (yes: ReadonlySet<string>) => Changes;
  /** The files of the project that `plan` goes by. */
  files: ProjectFile[];
  /** The picture in each sliced file, by its name. */
  pictures: ReadonlyMap<string, string | undefined>;
  /** Sliced files that were added to another bed than their name says. */
  unsure: ReadonlySet<string>;
  /** The beds that were chosen for sliced files. */
  beds: ReadonlyMap<string, number>;
}

async function readAll(files: File[]): Promise<{ read: ReadFile[]; failures: Failure[] }> {
  const read: ReadFile[] = [];
  const failures: Failure[] = [];
  // One at a time: they can be large.
  for (const file of files) {
    try {
      const parsed = await readPrintFile(file);
      read.push({
        ...parsed,
        picture: parsed.picture && (await shrinkPicture(parsed.picture)),
        model: parsed.kind === 'model' ? file : undefined,
      });
    } catch (error) {
      const message = error instanceof UnreadableFile ? error.message : 'It couldn’t be read.';
      failures.push({ name: file.name, message });
    }
  }
  return { read, failures };
}

/**
 * Puts sliced files in with the model they were made from, as far as they match
 * it. `bed` is the one they were added to. `unsure` has the names of files that
 * say they are another one.
 */
function planSliced(read: ReadFile[], model: ProjectFile, bed?: number) {
  const failures: Failure[] = [];
  const unsure = new Set<string>();
  let { beds } = model;
  let count = 0;
  for (const file of read) {
    const unknown = unknownFilaments(file, model);
    const sliced = bedOf(file);
    const named = bedInName(sliced.name, model.bedCount);
    if (bed && named && named !== bed) unsure.add(sliced.name);
    else if (bed && model.bedCount > 1) sliced.number = bed;
    // With one bed, a new sliced file is a new version of the one there was.
    const next = withBed(
      model.bedCount === 1 && beds.length === 1 ? [{ ...beds[0], name: file.name }] : beds,
      sliced,
    );
    if (file.kind !== 'sliced') {
      failures.push({ name: file.name, message: 'Only a sliced file has grams.' });
    } else if (unknown.length > 0) {
      const which = `filament ${listNames(unknown.map(String))}`;
      failures.push({ name: file.name, message: `It uses ${which}, and ${model.name} doesn’t.` });
    } else if (next.length > model.bedCount) {
      failures.push({ name: file.name, message: `Every bed of ${model.name} has a sliced file.` });
    } else {
      beds = next;
      count += 1;
    }
  }
  const changes: Changes = {
    add: [],
    models: [],
    change: count > 0 ? [{ id: model.id, beds }] : [],
  };
  return { changes, failures, unsure };
}

/**
 * Reads files and adds them to a project. Without anything to ask or to say
 * they are saved right away; otherwise `waiting` has what to show first.
 */
export function useAddFiles(
  workspaceId: string,
  project: Project,
  onAdded: (files: ProjectFile[]) => void,
) {
  const { mutateAsync, isPending, error, reset } = useChangeFiles(workspaceId, project.id);
  const { mutate: storeModel } = useStoreModel(workspaceId);
  const [isReading, setIsReading] = useState(false);
  const [waiting, setWaiting] = useState<Waiting | null>(null);

  const close = () => {
    reset();
    setWaiting(null);
  };

  /** The sliced files whose bed has to be chosen, which depends on the answers before it. */
  const choicesOf = ({ plan, yes, files, unsure }: Waiting) => bedChoices(plan(yes), files, unsure);
  const isWaiting = (next: Waiting) =>
    next.questions.length > 0 || next.failures.length > 0 || choicesOf(next).length > 0;

  async function save(next: Waiting) {
    setWaiting(isWaiting(next) ? next : null);
    const chosen = chosenBeds(choicesOf(next), next.beds);
    const { models, ...changes } = placeBeds(next.plan(next.yes), next.files, chosen);
    let added: ProjectFile[];
    try {
      added = await mutateAsync(changes);
    } catch {
      // Kept, so it can be tried again. The dialog has the reason.
      setWaiting(next);
      return;
    }
    close();
    onAdded(added);
    // Also when the person has gone to another page by now.
    added.forEach(({ id }, i) => {
      const content = models[i];
      if (content) storeModel({ file: { id, projectId: project.id }, content });
    });
  }

  /** `model`: they are the sliced files of this one, and of its `bed` when that's known. */
  async function start(files: File[], model?: ProjectFile, bed?: number) {
    reset();
    setIsReading(true);
    const { read, failures } = await readAll(files);
    setIsReading(false);

    const about = {
      files: project.files,
      pictures: new Map(
        [...project.files, ...read]
          .filter(({ kind }) => kind === 'sliced')
          .map((file) => [bedOf(file).name, file.picture]),
      ),
      beds: new Map<string, number>(),
    };
    let next: Waiting;
    if (model) {
      const sliced = planSliced(read, model, bed);
      next = {
        ...about,
        unsure: sliced.unsure,
        failures: [...failures, ...sliced.failures],
        questions: [],
        yes: new Set(),
        count: read.length - sliced.failures.length,
        plan: () => sliced.changes,
      };
    } else {
      const questions = questionsAbout(read, project.files);
      next = {
        ...about,
        unsure: new Set(),
        failures,
        questions,
        yes: new Set(questions.map(({ id }) => id)),
        count: read.length,
        plan: (yes) => planChanges(read, project.files, questions, yes),
      };
    }
    if (isWaiting(next)) setWaiting(next);
    else await save(next);
  }

  const choices = waiting ? choicesOf(waiting) : [];
  const chosen = chosenBeds(choices, waiting?.beds ?? new Map());
  /** A model that's added in the same go, so it isn't in the 3D view yet. */
  const newModel = ({ model }: BedChoice): NewModel | undefined => {
    if (!waiting || !('place' in model)) return undefined;
    const { add, models } = waiting.plan(waiting.yes);
    const content = models[model.place];
    return content && { ...add[model.place], content };
  };
  return {
    start,
    isBusy: isReading || isPending,
    isSaving: isPending,
    error: error?.message,
    waiting,
    answer: (id: string, isYes: boolean) =>
      setWaiting((current) => {
        if (!current) return current;
        const yes = new Set(current.yes);
        if (isYes) yes.add(id);
        else yes.delete(id);
        return { ...current, yes };
      }),
    /** Which bed a sliced file is, as far as that has to be asked. */
    choices: choices.map((choice) => ({
      ...choice,
      picture: waiting?.pictures.get(choice.name),
      chosen: chosen.get(choice.id),
      newModel: newModel(choice),
    })),
    chooseBed: (id: string, number: number) =>
      setWaiting(
        (current) =>
          current && { ...current, beds: answerBed(choicesOf(current), current.beds, id, number) },
      ),
    confirm: () => void (waiting && save(waiting)),
    close,
  };
}

export type AddFiles = ReturnType<typeof useAddFiles>;
