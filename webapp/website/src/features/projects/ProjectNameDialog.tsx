import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../components/Button';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { TextInput } from '../../components/TextInput';
import { LIMITS } from '../../utils/limits';
import styles from './dialogs.module.css';

export interface ProjectNameDialogProps {
  title: string;
  saveLabel: string;
  name?: string;
  pending: boolean;
  error?: string;
  onSave: (name: string) => void;
  onClose: () => void;
}

/** Asks for a project's name, to add or rename one. */
export function ProjectNameDialog({
  title,
  saveLabel,
  name: before = '',
  pending,
  error,
  onSave,
  onClose,
}: ProjectNameDialogProps) {
  const formId = useId();
  const [name, setName] = useState(before);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSave(name.trim());
  }

  return (
    <Modal
      title={title}
      onCancel={onClose}
      closeOnEscape={!pending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={pending}>
            {pending ? 'Saving…' : saveLabel}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit}>
        <Field label="Name">
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Desk lamp"
            maxLength={LIMITS.name}
            autoComplete="off"
            // Spaces alone aren't a name.
            pattern=".*\S.*"
            title="Give the project a name"
            required
          />
        </Field>
        {error && <ErrorMessage message={error} />}
      </form>
    </Modal>
  );
}
