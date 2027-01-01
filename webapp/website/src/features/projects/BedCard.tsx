import { useId } from 'react';
import type { Printer, Spool } from '../../api/types';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ColorSwatch } from '../../components/ColorSwatch';
import { FileButton } from '../../components/FileButton';
import { LoadingSpool } from '../../components/LoadingSpool';
import { Text } from '../../components/Text';
import { formatWeight, type WeightUnit } from '../../utils/units';
import { findSpool, placeLabel } from '../printers/printers';
import { filamentName } from './needs';
import type { Picture } from './model/pictures';
import { PictureButton } from './PictureButton';
import type { BedFilament, BedPlan } from './planBeds';
import { countOf } from './projectText';
import { PRINT_FILES } from './reading/readPrintFile';
import styles from './BedCard.module.css';

export interface BedCardProps {
  plan: BedPlan;
  /** Its 3MF is being read to find out what it needs, or was, and doesn't say. */
  reading?: 'busy' | 'unsaid';
  printers: Printer[];
  weightUnit: WeightUnit;
  /** What's on it, while there is a model to see that in. */
  picture?: Picture;
  /** Whether the model shows only this bed. */
  isHighlighted?: boolean;
  onHighlight: () => void;
  /**
   * Opens the spools to choose from for a filament: one more, or one in place of `instead`.
   * Leave out for someone who may only look.
   */
  onChoose?: (key: string, instead?: string[]) => void;
  /** Takes the sliced file of this bed. Leave out for someone who may only look. */
  onAddSliced?: (files: File[]) => void;
  isSaving?: boolean;
}

/** One bed: the filaments to have in the printer for it, and where their spools are. */
export function BedCard({
  plan,
  reading,
  printers,
  weightUnit,
  picture,
  isHighlighted = false,
  onHighlight,
  onChoose,
  onAddSliced,
  isSaving,
}: BedCardProps) {
  const headingId = useId();
  const { title, files, copies, printed, filaments, isSliced, isMixed, isUnread } = plan;
  const isPrinted = printed >= copies;
  const total = filaments.reduce((sum, { grams }) => sum + (grams ?? NaN), 0);
  const about = [
    countOf(filaments.length, 'filament'),
    total > 0 && `${formatWeight(total, weightUnit)}${copies > 1 ? ' each' : ''}`,
    !isSliced && 'Not sliced yet',
    copies > 1 && `${printed} of ${copies} printed`,
  ];

  return (
    <Card as="section" padding="none" aria-labelledby={headingId} className={styles.bed}>
      <div className={styles.head}>
        {picture && (
          <PictureButton
            picture={picture}
            label={`Show only this bed, ${title}`}
            isPressed={isHighlighted}
            onClick={onHighlight}
          />
        )}
        <div className={styles.text}>
          <Text variant="title" as="h3" id={headingId}>
            {title}
          </Text>
          {files.length > 0 && (
            <Text variant="meta" as="p">
              {files.join(' · ')}
            </Text>
          )}
          <Text variant="meta" as="p">
            {about.filter(Boolean).join(' · ')}
          </Text>
        </div>
        {isPrinted && (
          <Badge variant="status" tone="success">
            Printed
          </Badge>
        )}
        {onAddSliced && !isSliced && !isPrinted && (
          <FileButton
            variant="secondary"
            size="sm"
            accept={PRINT_FILES}
            multiple={isMixed}
            aria-label={`${isMixed ? 'Add sliced files' : 'Add sliced file'}, ${title}`}
            onFiles={onAddSliced}
            disabled={isSaving}
          >
            {isMixed ? 'Add sliced files' : 'Add sliced file'}
          </FileButton>
        )}
      </div>
      {isMixed &&
        (reading === 'busy' ? (
          <LoadingSpool size="sm" message="Finding out which bed needs which of these…" />
        ) : (
          <Text variant="meta" as="p">
            {reading === 'unsaid'
              ? 'The file doesn’t say which bed needs which of these. Maybe a part stands beside the beds.'
              : 'Filacrypt doesn’t know which bed needs which of these.'}
            {isUnread && !reading && ` Add ${files[0]} again to find out.`}
          </Text>
        ))}
      <ul className={styles.filaments}>
        {filaments.map((filament) => (
          <li key={filament.need.key} className={styles.filament}>
            <ColorSwatch color={filament.need.colorHex ?? 'var(--color-chip)'} round />
            <div className={styles.text}>
              <Text as="p" className={styles.name}>
                {filamentName(filament.need)}
              </Text>
              {filament.grams !== undefined && !isPrinted && (
                <Text variant="meta" as="p">
                  {formatWeight(filament.grams, weightUnit)} needed{copies > 1 && ' for each'}
                </Text>
              )}
              {!isPrinted && <Spools filament={filament} printers={printers} />}
            </div>
            {onChoose && !isPrinted && (
              <SpoolButtons
                filament={filament}
                title={title}
                onChoose={(instead) => onChoose(filament.need.key, instead)}
                isSaving={isSaving}
              />
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface SpoolButtonsProps {
  filament: BedFilament;
  /** The name of the bed. */
  title: string;
  onChoose: (instead?: string[]) => void;
  isSaving?: boolean;
}

/** Chooses a spool, adds one when they aren't enough, or takes another one instead. */
function SpoolButtons({
  filament: { need, spools, isShort },
  title,
  onChoose,
  isSaving,
}: SpoolButtonsProps) {
  const isChosen = spools.length > 0;
  const rest = `${filamentName(need)}, ${title}`;
  return (
    <div className={styles.buttons}>
      {(isShort || !isChosen) && (
        <Button
          variant="secondary"
          size="sm"
          aria-label={`${isChosen ? 'Add another spool' : 'Choose a spool'}, ${rest}`}
          onClick={() => onChoose()}
          disabled={isSaving}
        >
          {isChosen ? 'Add' : 'Choose'}
        </Button>
      )}
      {isChosen && (
        <Button
          variant="secondary"
          size="sm"
          aria-label={`Change spool, ${rest}`}
          onClick={() => onChoose(spools.map(({ id }) => id))}
          disabled={isSaving}
        >
          Change
        </Button>
      )}
    </div>
  );
}

function Spools({
  filament: { spools, isShort },
  printers,
}: Pick<BedCardProps, 'printers'> & { filament: BedFilament }) {
  const where = (spool: Spool) => {
    const place = findSpool(printers, spool.id);
    return place ? placeLabel(place.printer, place.slot) : spool.storageLocation;
  };
  return (
    <>
      {spools.map((spool) => (
        <Text key={spool.id} variant="meta" as="p">
          {[spool.materialName, where(spool)].filter(Boolean).join(' · ')}
        </Text>
      ))}
      {isShort ? (
        <Text variant="meta" tone="warning" as="p">
          Not enough for this bed
        </Text>
      ) : (
        spools.length === 0 && (
          <Text variant="meta" tone="warning" as="p">
            No spool chosen
          </Text>
        )
      )}
    </>
  );
}
