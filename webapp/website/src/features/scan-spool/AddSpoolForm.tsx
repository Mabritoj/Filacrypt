import { useState, type FormEvent } from 'react';
import type { SpoolUpdates } from '../../api/spools';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Text } from '../../components/Text';
import { SpoolFields } from '../spool-form/SpoolFields';
import { splitSpoolError, type SpoolDraft, type SpoolField } from '../spool-form/spoolForm';
import { useSpoolForm } from '../spool-form/useSpoolForm';
import styles from './AddSpoolForm.module.css';

const DETAILS: SpoolField[] = [
  'brand',
  'materialName',
  'materialType',
  'finish',
  'colorHex',
  'filamentDiameterMm',
  'netWeightG',
  'emptyContainerWeightG',
];
const PRINT_SETTINGS: SpoolField[] = ['minNozzleTempC', 'maxNozzleTempC', 'minBedTempC'];

export interface AddSpoolFormProps {
  /** What's known so far. Leave `remainingWeightG` out for a spool that is full. */
  draft: SpoolDraft;
  /** Over the first fields. */
  title: string;
  isSubmitting: boolean;
  /** Why the last try to save it failed. */
  error: Error | null;
  onCancel: () => void;
  /**
   * Receives the facts that were filled in or changed; `null` for ones that
   * were emptied. Call `onError` when saving them fails.
   */
  onSubmit: (facts: SpoolUpdates, onError: (error: Error) => void) => void;
}

/** The facts worth asking for when a spool is added. The rest can wait for its own page. */
export function AddSpoolForm({
  draft,
  title,
  isSubmitting,
  error,
  onCancel,
  onSubmit,
}: AddSpoolFormProps) {
  const form = useSpoolForm(draft);
  const [isNew, setIsNew] = useState(draft.remainingWeightG === undefined);
  const { netWeightG } = form.values;
  const shown = [...DETAILS, ...PRINT_SETTINGS, ...(isNew ? [] : (['remainingWeightG'] as const))];
  const { message } = splitSpoolError(error, shown);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const facts = form.submit(element, {
      entered: isNew ? { ...form.values, remainingWeightG: netWeightG } : form.values,
    });
    if (!facts) return;
    onSubmit(facts, (failure) => form.showErrors(splitSpoolError(failure, shown).errors, element));
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Text variant="label" as="h2" className={styles.heading}>
        {title}
      </Text>
      <SpoolFields form={form} fields={DETAILS} />

      <Checkbox
        className={styles.isNew}
        checked={isNew}
        onChange={(event) => setIsNew(event.target.checked)}
      >
        Brand new spool{netWeightG.trim() !== '' && ` (${netWeightG} g)`}
      </Checkbox>
      {!isNew && <SpoolFields form={form} fields={['remainingWeightG']} />}

      <div className={styles.printSettings}>
        <Text variant="label" as="h2" className={styles.heading}>
          Print settings, if you know them
        </Text>
        <SpoolFields form={form} fields={PRINT_SETTINGS} />
      </div>

      {message && <ErrorMessage message={message} />}
      <div className={styles.actions}>
        <Button variant="secondary" className={styles.cancelButton} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className={styles.submitButton} loading={isSubmitting}>
          {isSubmitting ? 'Adding…' : 'Add to inventory'}
        </Button>
      </div>
    </form>
  );
}
