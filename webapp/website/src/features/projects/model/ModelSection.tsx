import { useId, useState } from 'react';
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
import { cx } from '../../../utils/cx';
import { formatFileSize } from '../../../utils/format';
import type { AllocatedNeed } from '../allocate';
import { ProjectPicture } from '../ProjectPicture';
import { UnreadableFile } from '../reading/types';
import { modelColors } from './modelColors';
import { ModelView } from './ModelView';
import { readShapes } from './readShapes';
import styles from './ModelSection.module.css';

export interface ModelSectionProps {
  workspaceId: string;
  /** Those that have a model to show; at least one. */
  files: ProjectFile[];
  /** What the project needs, with the spools chosen for it. */
  needs: AllocatedNeed[];
  className?: string;
}

/** A project's model in 3D, in the colors of the spools chosen for it. */
export function ModelSection({ workspaceId, files, needs, className }: ModelSectionProps) {
  const headingId = useId();
  const uploads = useModelUploads(workspaceId);
  const storeModel = useStoreModel(workspaceId);
  const [chosenId, setChosenId] = useState<string>();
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

  return (
    <section aria-labelledby={headingId} className={cx(styles.section, className)}>
      <Text variant="h2" id={headingId} className={styles.heading}>
        3D view
      </Text>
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
              colors={modelColors(file, needs)}
              label={`${file.name} in 3D`}
            />
            <Text variant="meta" as="p">
              In the colors of the spools you choose. Until then, a part has the color from its
              file.
            </Text>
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
    </section>
  );
}
