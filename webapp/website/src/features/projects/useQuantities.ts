import { useEffect, useRef, useState } from 'react';
import { useChangeFiles, type ProjectFileChange } from '../../api/projects';
import type { Project, ProjectFile } from '../../api/types';
import { withCopies } from './needs';

/** How long to wait for the next click before saving. */
const SAVE_AFTER_MS = 500;

type Copies = Pick<ProjectFileChange, 'copies' | 'bedCopies'>;

/**
 * The quantities of a project's beds. A new one shows at once, and so does what
 * follows from it. It's saved a moment later, so five clicks are one change.
 */
export function useQuantities(workspaceId: string, project: Project) {
  const { mutateAsync, error, reset } = useChangeFiles(workspaceId, project.id);
  /** What isn't saved yet, by the ID of the file. */
  const [unsaved, setUnsaved] = useState<ReadonlyMap<string, Copies>>(new Map());
  /** One after the other, so the last one stays. */
  const queue = useRef(Promise.resolve());
  const waiting = useRef(new Map<string, { copies: Copies; timer: number }>());

  const save = (id: string) => {
    const { copies, timer } = waiting.current.get(id)!;
    clearTimeout(timer);
    waiting.current.delete(id);
    // The page has the saved ones by then, or the ones from before when it failed.
    const done = () =>
      setUnsaved((current) => {
        if (current.get(id) !== copies) return current;
        const next = new Map(current);
        next.delete(id);
        return next;
      });
    queue.current = queue.current.then(() =>
      mutateAsync({ change: [{ id, ...copies }] }).then(done, done),
    );
  };

  const saveNow = useRef(save);
  useEffect(() => {
    saveNow.current = save;
  });
  // Someone who leaves the page right after a click meant it too.
  useEffect(() => {
    const left = waiting.current;
    return () => [...left.keys()].forEach((id) => saveNow.current(id));
  }, []);

  return {
    /** The project, with what isn't saved yet. */
    project: {
      ...project,
      files: project.files.map((file) =>
        unsaved.has(file.id) ? { ...file, ...unsaved.get(file.id) } : file,
      ),
    },
    isSaving: unsaved.size > 0,
    error,
    /** `beds` are numbers, from 1. None are for a bed of which it isn't known which one it is. */
    setQuantity: (file: ProjectFile, beds: number[], quantity: number) => {
      const { id } = file;
      const copies = withCopies(file, beds, quantity);
      reset();
      clearTimeout(waiting.current.get(id)?.timer);
      const timer = window.setTimeout(() => saveNow.current(id), SAVE_AFTER_MS);
      waiting.current.set(id, { copies, timer });
      setUnsaved((current) => new Map(current).set(id, copies));
    },
  };
}
