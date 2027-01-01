import type { ProjectFile } from '../../api/types';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { FileButton } from '../../components/FileButton';
import { Text } from '../../components/Text';
import { printUnits, unslicedBeds } from './needs';
import { listNames } from './projectText';
import { PRINT_FILES } from './reading/readPrintFile';
import styles from './SlicedHint.module.css';

export interface SlicedHintProps {
  files: ProjectFile[];
  /** Whether the project knows any grams yet. */
  hasGrams: boolean;
  /** Adds the sliced files of a model. */
  onAddSliced: (files: File[], model: ProjectFile) => void;
  /** Goes to the files, where each has its own button. */
  onShowFiles: () => void;
  isSaving?: boolean;
}

/** Whether it has beds that aren't sliced, and are still to print. */
const isLeft = (file: ProjectFile) =>
  file.kind === 'model' &&
  printUnits(file).some(({ bed, printed, copies }) => bed === undefined && printed < copies);

/** What isn't sliced, as the start of a sentence. */
function unsliced(files: ProjectFile[]): string {
  if (files.length > 1) return `${listNames(files.map(({ name }) => name))} aren't sliced yet.`;
  const [file] = files;
  if (file.beds.length === 0) return `${file.name} isn't sliced yet.`;
  const left = file.bedCount - file.beds.length;
  const numbers = unslicedBeds(file);
  return left === 1
    ? `${numbers ? `Bed ${numbers[0]}` : 'One bed'} of ${file.name} isn't sliced yet.`
    : `${left} beds of ${file.name} aren't sliced yet.`;
}

/** Says why there are no grams, or not all of them, and takes the files that have them. */
export function SlicedHint({
  files,
  hasGrams,
  onAddSliced,
  onShowFiles,
  isSaving,
}: SlicedHintProps) {
  const left = files.filter(isLeft);
  if (left.length === 0) return null;
  const isOne = left.length === 1 && left[0].bedCount - left[0].beds.length === 1;
  const what = isOne ? 'the sliced file' : 'the sliced files';

  return (
    <Card tone="warning" padding="none" className={styles.hint}>
      <div className={styles.text}>
        <Text as="p" tone="warning" className={styles.title}>
          {hasGrams ? unsliced(left) : 'Only colors so far'}
        </Text>
        <Text variant="meta" tone="default" as="p">
          {hasGrams
            ? `Add ${what} from PrusaSlicer to count that filament too.`
            : `Add ${what} from PrusaSlicer to see how many grams each filament takes, and if a spool is enough.`}
        </Text>
      </div>
      {left.length === 1 ? (
        <FileButton
          variant="secondary"
          size="sm"
          accept={PRINT_FILES}
          multiple={!isOne}
          onFiles={(chosen) => onAddSliced(chosen, left[0])}
          disabled={isSaving}
        >
          {isOne ? 'Add sliced file' : 'Add sliced files'}
        </FileButton>
      ) : (
        <Button variant="secondary" size="sm" onClick={onShowFiles}>
          Show files
        </Button>
      )}
    </Card>
  );
}
