import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';
import { LoadingSpool } from '../../components/LoadingSpool';
import { Text } from '../../components/Text';
import type { BedChoice } from './bedChoices';
import { pictureBeds } from './model/drawShapes';
import { modelColors } from './model/modelColors';
import { readShapes } from './model/readShapes';
import { bedKey, type Picture, type Pictures } from './model/pictures';
import { ProjectPicture } from './ProjectPicture';
import type { NewModel } from './useAddFiles';
import styles from './BedPictures.module.css';

export interface BedPicturesProps extends Pick<BedChoice, 'model' | 'options'> {
  /** The picture in the sliced file, if it has one. */
  sliced?: string;
  /** The model, when it's added in the same go. */
  newModel?: NewModel;
  /** The bed that is chosen now. */
  chosen?: number;
  /** What the 3D view has drawn. */
  pictures: Pictures;
}

/** A sliced file beside the bed that is chosen for it, to see if they are the same. */
export function BedPictures({
  sliced,
  model,
  newModel,
  options,
  chosen,
  pictures,
}: BedPicturesProps) {
  const drawn = useQuery({
    queryKey: queryKeys.newBeds(newModel?.name ?? '', newModel?.content.size ?? 0),
    queryFn: async ({ signal }) =>
      pictureBeds(await readShapes(newModel!.content, signal), modelColors(newModel!, [])),
    enabled: newModel !== undefined,
    gcTime: 0,
    staleTime: Infinity,
    structuralSharing: false,
    // It's only to help with choosing.
    retry: false,
  });
  const pictureOf = (bed: number): Picture | undefined => {
    if ('fileId' in model) return pictures.get(bedKey(model.fileId, bed));
    if (drawn.isLoading) return { state: 'drawing' };
    const url = drawn.data?.get(bed);
    return url ? { state: 'drawn', url } : undefined;
  };
  const hasBeds = options.some(({ number }) => pictureOf(number));
  const picture = chosen === undefined ? undefined : pictureOf(chosen);
  if (!sliced && !hasBeds) return null;

  return (
    <div className={styles.pictures}>
      {sliced && (
        <Captioned text="The sliced file">
          <ProjectPicture picture={sliced} filaments={[]} size="lg" />
        </Captioned>
      )}
      {hasBeds && (
        <Captioned text={chosen === undefined ? 'The bed you choose' : `Bed ${chosen}`}>
          {picture?.state === 'drawn' ? (
            <ProjectPicture picture={picture.url} filaments={[]} size="lg" />
          ) : (
            <div className={styles.waiting}>
              {picture ? (
                <LoadingSpool size="sm" message="Drawing…" />
              ) : (
                <Text variant="meta">
                  {chosen === undefined ? 'Choose a bed to see it' : "There's nothing on it"}
                </Text>
              )}
            </div>
          )}
        </Captioned>
      )}
    </div>
  );
}

function Captioned({ text, children }: { text: string; children: ReactNode }) {
  return (
    <figure className={styles.captioned}>
      {children}
      <Text as="figcaption" variant="meta">
        {text}
      </Text>
    </figure>
  );
}
