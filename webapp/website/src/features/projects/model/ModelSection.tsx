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
import { formatFileSize } from '../../../utils/format';
import type { AllocatedNeed } from '../allocate';
import { filamentName } from '../needs';
import { ProjectPicture } from '../ProjectPicture';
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
  /** Pictures of the parts of each need, by its key, for as long as there's a model to draw them from. */
  onPartPictures: (pictures: ReadonlyMap<string, string>) => void;
}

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
  const [takePictures, setTakePictures] = useState<Drawing['takePictures']>();
  /** The stored ones that were asked for: they can be large to download. */
  const [openedIds, setOpenedIds] = useState<string[]>([]);

  // One that was just added is what the person wants to see.
  const file =
    files.find(({ id }) => id === chosenId) ??
    files.filter(({ id }) => uploads.has(id)).at(-1) ??
    files[0];
  const upload = uploads.get(file.id);
  const isOpen = !!upload || openedIds.includes(file.id);
  const shapes = useQuery({
    queryKey: queryKeys.shapes(workspaceId, file.id),
    queryFn: async () => readShapes(upload?.content ?? (await fetchModel(workspaceId, file))),
    enabled: isOpen,
    staleTime: Infinity,
    // Tens of millions of numbers: not kept for later, and not compared.
    gcTime: 0,
    structuralSharing: false,
    retry: false,
  });

  // A function in state has to come from a function.
  const handleReady = useCallback(
    (next?: Drawing['takePictures']) => setTakePictures(() => next),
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
      colors: indexes.map((i) => colors.get(i)),
    })),
  );
  useEffect(() => {
    if (!takePictures) return;
    const all = JSON.parse(wanted) as { key: string; indexes: number[] }[];
    // After the model itself is on the screen.
    const timer = setTimeout(() => {
      const pictures = takePictures(all.map(({ indexes }) => indexes));
      onPartPictures(new Map(pictures.map((picture, i) => [all[i].key, picture])));
    });
    return () => clearTimeout(timer);
  }, [takePictures, wanted, onPartPictures]);
  // Another model has other parts.
  useEffect(() => () => onPartPictures(new Map()), [file.id, onPartPictures]);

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
          <Button variant="secondary" onClick={() => void shapes.refetch()}>
            Try again
          </Button>
        </>
      ) : isOpen ? (
        <div className={styles.waiting}>
          <LoadingSpool message={upload ? 'Building the 3D view…' : 'Getting the model…'} />
        </div>
      ) : (
        <div className={styles.closed}>
          <ProjectPicture picture={file.picture} filaments={file.filaments} size="lg" />
          <div className={styles.open}>
            <Button onClick={() => setOpenedIds((ids) => [...ids, file.id])}>View in 3D</Button>
            <Text variant="meta">{formatFileSize(file.modelBytes ?? 0)} to download</Text>
          </div>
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
