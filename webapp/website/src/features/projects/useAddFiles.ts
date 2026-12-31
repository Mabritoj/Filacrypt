import { useState } from 'react';
import { useStoreModel } from '../../api/models';
import { useChangeFiles, type NewProjectFile, type ProjectFileChange } from '../../api/projects';
import type { Project, ProjectFile } from '../../api/types';
import { bedOf, planChanges, questionsAbout, unknownFilaments, withBed } from './additions';
import type { Question, ReadFile } from './additions';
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

/** Files that were read, and wait for an answer. */
interface Waiting {
  failures: Failure[];
  questions: Question[];
  /** The questions answered with yes. */
  yes: ReadonlySet<string>;
  count: number;
  plan: (yes: ReadonlySet<string>) => Changes;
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

/** Puts sliced files in with the model they were made from, as far as they match it. */
function planBeds(read: ReadFile[], model: ProjectFile): { changes: Changes; failures: Failure[] } {
  const failures: Failure[] = [];
  let { beds } = model;
  let count = 0;
  for (const file of read) {
    const unknown = unknownFilaments(file, model);
    // With one bed, a new sliced file is a new version of the one there was.
    const next = withBed(
      model.bedCount === 1 && beds.length === 1 ? [{ ...beds[0], name: file.name }] : beds,
      bedOf(file),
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
  return {
    changes: { add: [], models: [], change: count > 0 ? [{ id: model.id, beds }] : [] },
    failures,
  };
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

  async function save(next: Waiting) {
    setWaiting(next.questions.length > 0 || next.failures.length > 0 ? next : null);
    const { models, ...changes } = next.plan(next.yes);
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

  /** `model`: they are the sliced files of this one. */
  async function start(files: File[], model?: ProjectFile) {
    reset();
    setIsReading(true);
    const { read, failures } = await readAll(files);
    setIsReading(false);

    let next: Waiting;
    if (model) {
      const beds = planBeds(read, model);
      next = {
        failures: [...failures, ...beds.failures],
        questions: [],
        yes: new Set(),
        count: read.length - beds.failures.length,
        plan: () => beds.changes,
      };
    } else {
      const questions = questionsAbout(read, project.files);
      next = {
        failures,
        questions,
        yes: new Set(questions.map(({ id }) => id)),
        count: read.length,
        plan: (yes) => planChanges(read, project.files, questions, yes),
      };
    }
    if (next.questions.length > 0 || next.failures.length > 0) setWaiting(next);
    else await save(next);
  }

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
    confirm: () => void (waiting && save(waiting)),
    close,
  };
}

export type AddFiles = ReturnType<typeof useAddFiles>;
