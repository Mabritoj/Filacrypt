import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { canBeStored, fetchModel, useModelUploads, useStoreModel } from '../../../api/models';
import { queryKeys } from '../../../api/queryKeys';
import type { ProjectFile } from '../../../api/types';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { Field } from '../../../components/Field';
import { LoadingSpool } from '../../../components/LoadingSpool';
import { Select } from '../../../components/Select';
import { Text } from '../../../components/Text';
import type { AllocatedNeed } from '../allocate';
import { filamentName } from '../needs';
import { UnreadableFile } from '../reading/types';
import type { Drawing } from './drawShapes';
import { modelColors, modelParts } from './modelColors';
import { ModelView } from './ModelView';
import { readShapes } from './readShapes';
import styles from './ModelSection.module.css';

export interface ModelSectionProps {
  workspaceId: string;
  /** Those that have a model to show; at least one. */
  files: ProjectFile[];
  /** What the project needs, with the spools chosen for it. */
  needs: AllocatedNeed[];
  /** The one whose parts are shown. Without one, all of them are. */
  highlighted?: AllocatedNeed;
  onShowAll: () => void;
  onPartPictures: (pictures: PartPictures) => void;
}

/**
 * What the parts of each need look like, by its key: nothing for one that's still
 * to be drawn. A need that isn't in it has no parts in the model.
 */
export type PartPictures = ReadonlyMap<string, string | undefined>;

/** The parts to draw for a need, and what tells one picture of them from another. */
interface Wanted {
  key: string;
  indexes: number[];
  look: string;
}

/** Lets the page go on between one picture and the next. */
const PICTURE_EVERY_MS = 80;

/** A project's model in 3D, in the colors of the spools chosen for it. */
export function ModelSection({
  workspaceId,
  files,
  needs,
  highlighted,
  onShowAll,
  onPartPictures,
}: ModelSectionProps) {
  const uploads = useModelUploads(workspaceId);
  const storeModel = useStoreModel(workspaceId);
  const [chosenId, setChosenId] = useState<string>();
  const [takePicture, setTakePicture] = useState<Drawing['takePicture'] | null>();
  /** Every one that was drawn, by what's on it. */
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());

  // One that was just added is what the person wants to see.
  const file =
    files.find(({ id }) => id === chosenId) ??
    files.filter(({ id }) => uploads.has(id)).at(-1) ??
    files[0];
  const upload = uploads.get(file.id);
  const shapes = useQuery({
    queryKey: queryKeys.shapes(workspaceId, file.id),
    queryFn: async ({ signal }) =>
      readShapes(upload?.content ?? (await fetchModel(workspaceId, file, signal)), signal),
    staleTime: Infinity,
    // Tens of millions of numbers: not kept for later, and not compared.
    gcTime: 0,
    structuralSharing: false,
    retry: false,
  });

  // A function in state has to come from a function.
  const handleReady = useCallback(
    (next?: Drawing['takePicture'] | null) => setTakePicture(() => next),
    [],
  );
  const colors = modelColors(file, needs);
  const parts = modelParts(file, needs);
  const highlight = highlighted && parts.get(highlighted.key);

  // As text, because these are new ones each time the page renders.
  const wanted = JSON.stringify(
    [...parts].map(([key, indexes]) => ({
      key,
      indexes,
      look: [file.id, ...indexes.map((index) => `${index} ${colors.get(index)}`)].join(),
    })),
  );
  const canDraw = !shapes.isError && takePicture !== null;
  useEffect(() => {
    const all = JSON.parse(wanted) as Wanted[];
    onPartPictures(new Map(canDraw ? all.map(({ key, look }) => [key, pictures.get(look)]) : []));
    const next = all.find(({ look }) => !pictures.has(look));
    if (!takePicture || !next) return;
    // Again and again, for when a phone has just taken the graphics memory back.
    const timer = setInterval(() => {
      const picture = takePicture(next.indexes);
      if (!picture) return;
      // The page may take longer than this to draw the next one.
      clearInterval(timer);
      setPictures((drawn) => new Map(drawn).set(next.look, picture));
    }, PICTURE_EVERY_MS);
    return () => clearInterval(timer);
  }, [wanted, pictures, takePicture, canDraw, onPartPictures]);
  // Without the model there's nothing to show the parts in.
  useEffect(() => () => onPartPictures(new Map()), [onPartPictures]);

  return (
    <Card className={styles.card}>
      {files.length > 1 && (
        <Field label="Model">
          <Select value={file.id} onChange={(event) => setChosenId(event.target.value)}>
            {files.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {shapes.data ? (
        <>
          <ModelView
            shapes={shapes.data}
            colors={colors}
            highlight={highlight}
            onReady={handleReady}
            label={`${file.name} in 3D`}
          />
          {highlighted && highlight ? (
            <div className={styles.open}>
              <Text variant="meta" role="status">
                Showing the parts for {filamentName(highlighted)}.
              </Text>
              <Button variant="secondary" size="sm" onClick={onShowAll}>
                Show everything
              </Button>
            </div>
          ) : (
            <Text variant="meta" as="p">
              In the colors of the spools you choose. Until then, a part has the color from its
              file.
            </Text>
          )}
        </>
      ) : shapes.isError ? (
        <>
          <Alert tone="error">
            {shapes.error instanceof UnreadableFile
              ? shapes.error.message
              : 'The model couldn’t be loaded.'}
          </Alert>
          {/* What's in the file doesn't change by reading it again. */}
          {!(shapes.error instanceof UnreadableFile) && (
            <Button variant="secondary" onClick={() => void shapes.refetch()}>
              Try again
            </Button>
          )}
        </>
      ) : (
        <div className={styles.waiting}>
          <LoadingSpool message={upload ? 'Building the 3D view…' : 'Getting the model…'} />
        </div>
      )}

      {upload?.status === 'pending' && (
        <Text variant="meta" as="p" role="status">
          Storing {file.name}, so you can open it later too. Keep Filacrypt open until it’s done.
        </Text>
      )}
      {upload?.status === 'error' && !file.modelBytes && (
        <>
          <Alert tone="warning">
            {file.name} isn’t stored, so it can’t be opened in 3D later. {upload.error}
          </Alert>
          {canBeStored(upload.content) && (
            <Button variant="secondary" onClick={() => storeModel.mutate(upload)}>
              Try again
            </Button>
          )}
        </>
      )}
    </Card>
  );
}
