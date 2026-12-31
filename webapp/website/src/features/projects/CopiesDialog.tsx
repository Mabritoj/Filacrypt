import { useId, useState, type FormEvent } from 'react';
import type { ProjectFile } from '../../api/types';
import { Button } from '../../components/Button';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { NumberInput } from '../../components/NumberInput';
import { LIMITS } from '../../utils/limits';
import styles from './dialogs.module.css';

export interface CopiesDialogProps {
  file: ProjectFile;
  pending: boolean;
  error?: string;
  onSave: (copies: number) => void;
  onClose: () => void;
}

/** How many times a file is printed. */
export function CopiesDialog({ file, pending, error, onSave, onClose }: CopiesDialogProps) {
  const formId = useId();
  const [copies, setCopies] = useState(String(file.copies));

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSave(Number(copies));
  }

  return (
    <Modal
      title="Copies"
      onCancel={onClose}
      closeOnEscape={!pending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={pending}>
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit}>
        <Field label={`How many times to print ${file.name}`}>
          <NumberInput
            value={copies}
            onChange={(event) => setCopies(event.target.value)}
            min={1}
            max={LIMITS.copies}
            step={1}
            inputMode="numeric"
            required
          />
        </Field>
        {error && <ErrorMessage message={error} />}
      </form>
    </Modal>
  );
}
