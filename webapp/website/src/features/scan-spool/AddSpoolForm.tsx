import { useState, type FormEvent } from 'react';
import type { SpoolUpdates } from '../../api/spools';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Text } from '../../components/Text';
import { SpoolFields } from '../spool-form/SpoolFields';
import type { SpoolDraft, SpoolField } from '../spool-form/spoolForm';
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
  onCancel: () => void;
  /** Receives the facts that were filled in or changed; `null` for ones that were emptied. */
  onSubmit: (facts: SpoolUpdates) => void;
}

/** The facts worth asking for when a spool is added. The rest can wait for its own page. */
export function AddSpoolForm({
  draft,
  title,
  isSubmitting,
  onCancel,
  onSubmit,
}: AddSpoolFormProps) {
  const form = useSpoolForm(draft);
  const [isNew, setIsNew] = useState(draft.remainingWeightG === undefined);
  const { netWeightG } = form.values;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const facts = form.submit(event.currentTarget, {
      entered: isNew ? { ...form.values, remainingWeightG: netWeightG } : form.values,
    });
    if (facts) onSubmit(facts);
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
