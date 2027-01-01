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
import { bedNumber, bedNumbers, filamentName } from '../needs';
import { bedKey, type Picture, type Pictures } from './pictures';
import { UnreadableFile } from '../reading/types';
import type { Drawing, Selection } from './drawShapes';
import { modelColors, modelParts } from './modelColors';
import { ModelView } from './ModelView';
import { bedsOf, readShapes } from './readShapes';
import styles from './ModelSection.module.css';

/** What the model shows of it: the parts of one filament, or one bed of a file. */
export type Highlight =
  { kind: 'parts'; need: AllocatedNeed } | { kind: 'bed'; fileId: string; bed: number };

export interface ModelSectionProps {
  workspaceId: string;
  /** Those that have a model to show; at least one. */
  files: ProjectFile[];
  /** The one of them to show. */
  file: ProjectFile;
  onOpen: (fileId: string) => void;
  /** What the project needs, with the spools chosen for it. */
  needs: AllocatedNeed[];
  /** Without one, all of the model is shown. */
  highlighted?: Highlight;
  onShowAll: () => void;
  /** Turns the model back to how it was at the start when this changes. */
  startOver: string;
  onPictures: (pictures: Pictures) => void;
}

/** What to take a picture of, and what tells one picture of it from another. */
interface Wanted {
  key: string;
  /** Nothing for what's in a model that isn't open. */
  selection?: Selection;
  look: string;
}

/** Lets the page go on between one picture and the next. */
const PICTURE_EVERY_MS = 80;

/** A project's model in 3D, in the colors of the spools chosen for it. */
export function ModelSection({
  workspaceId,
  files,
  file,
  onOpen,
  needs,
  highlighted,
  onShowAll,
  startOver,
  onPictures,
}: ModelSectionProps) {
  const uploads = useModelUploads(workspaceId);
  const storeModel = useStoreModel(workspaceId);
  const [takePicture, setTakePicture] = useState<Drawing['takePicture'] | null>();
  /** Every one that was drawn, by what's on it. */
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());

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
  /** The beds that can be shown on their own. Until the model is there, that's any of them. */
  const beds = (all: number) => {
    const there = shapes.data && all > 1 ? bedsOf(shapes.data) : undefined;
    return bedNumbers(all).filter((bed) => !there || there.has(bed));
  };
  const selection = ((): Selection | undefined => {
    if (highlighted?.kind === 'parts') {
      const filaments = parts.get(highlighted.need.key);
      return filaments && { filaments };
    }
    // With one bed, all of the model is on it.
    if (highlighted?.fileId !== file.id || file.bedCount === 1) return undefined;
    return beds(file.bedCount).includes(highlighted.bed) ? { bed: highlighted.bed } : undefined;
  })();

  const bedLook = (model: ProjectFile, bed: number) =>
    [bedKey(model.id, bed), ...modelColors(model, needs)].join();
  // As text, because these are new ones each time the page renders.
  const wanted = JSON.stringify([
    ...[...parts].map(([key, filaments]) => ({
      key,
      selection: { filaments },
      look: [file.id, ...filaments.map((index) => `${index} ${colors.get(index)}`)].join(),
    })),
    ...beds(file.bedCount).map((bed) => ({
      key: bedKey(file.id, bed),
      selection: file.bedCount > 1 ? { bed } : {},
      look: bedLook(file, bed),
    })),
  ] satisfies Wanted[]);
  const closed = JSON.stringify(
    files
      .filter(({ id }) => id !== file.id)
      .flatMap((other) =>
        bedNumbers(other.bedCount).map((bed) => ({
          key: bedKey(other.id, bed),
          look: bedLook(other, bed),
        })),
      ) satisfies Wanted[],
  );
  useEffect(() => {
    // Nothing can be drawn in this browser.
    if (takePicture === null) {
      onPictures(new Map());
      return;
    }
    const open = shapes.isError ? [] : (JSON.parse(wanted) as Wanted[]);
    onPictures(
      new Map(
        [...open, ...(JSON.parse(closed) as Wanted[])].map(({ key, selection, look }) => {
          const url = pictures.get(look);
          const picture: Picture = url
            ? { state: 'drawn', url }
            : { state: selection ? 'drawing' : 'closed' };
          return [key, picture];
        }),
      ),
    );
    const next = open.find(({ look }) => !pictures.has(look));
    if (!takePicture || !next) return;
    // Again and again, for when a phone has just taken the graphics memory back.
    const timer = setInterval(() => {
      const picture = takePicture(next.selection!);
      if (!picture) return;
      // The page may take longer than this to draw the next one.
      clearInterval(timer);
      setPictures((drawn) => new Map(drawn).set(next.look, picture));
    }, PICTURE_EVERY_MS);
    return () => clearInterval(timer);
  }, [wanted, closed, pictures, takePicture, shapes.isError, onPictures]);
  // Without the model there's nothing to show them in.
  useEffect(() => () => onPictures(new Map()), [onPictures]);

  return (
    <Card className={styles.card}>
      {files.length > 1 && (
        <Field label="Model">
          <Select value={file.id} onChange={(event) => onOpen(event.target.value)}>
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
            selection={selection}
            startOver={`${startOver} ${selection?.bed}`}
            onReady={handleReady}
            label={`${file.name} in 3D`}
          />
          {highlighted && selection && (
            <div className={styles.open}>
              <Text variant="meta" role="status">
                {highlighted.kind === 'parts'
                  ? `Showing the parts for ${filamentName(highlighted.need)}.`
                  : `Showing bed ${highlighted.bed}.`}
              </Text>
              <Button variant="secondary" size="sm" onClick={onShowAll}>
                Show everything
              </Button>
            </div>
          )}
          {highlighted?.kind === 'bed' && highlighted.fileId === file.id && (
            <BedFiles file={file} bed={highlighted.bed} isNamed={files.length > 1} />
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

interface BedFilesProps {
  file: ProjectFile;
  /** Its number, from 1. */
  bed: number;
  /** The name of the model is there already. */
  isNamed: boolean;
}

/** The files that what's shown of a bed comes from. */
function BedFiles({ file, bed, isNamed }: BedFilesProps) {
  const sliced = file.beds.find((other) => bedNumber(file, other) === bed);
  const names = [
    !isNamed && { label: 'Model', name: file.name },
    { label: 'Sliced file', name: sliced?.name ?? 'Not added yet' },
  ];
  return (
    <dl className={styles.files}>
      {names.map(
        (one) =>
          one && (
            <div key={one.label}>
              <Text variant="meta" as="dt">
                {one.label}
              </Text>
              <Text variant="bodySm" as="dd">
                {one.name}
              </Text>
            </div>
          ),
      )}
    </dl>
  );
}
