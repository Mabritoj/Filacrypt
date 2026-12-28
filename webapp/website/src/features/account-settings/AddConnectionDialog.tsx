import { useId, useRef, useState, type FormEvent } from 'react';
import { toConnectionCode, useCreateConnection } from '../../api/connections';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { TextInput } from '../../components/TextInput';
import styles from './AddConnectionDialog.module.css';

export interface AddConnectionDialogProps {
  workspaceId: string;
  onClose: () => void;
}

/** Names a connection, then shows its code: this once, since nobody can look it up later. */
export function AddConnectionDialog({ workspaceId, onClose }: AddConnectionDialogProps) {
  const createConnection = useCreateConnection(workspaceId);
  const formId = useId();
  const [name, setName] = useState('Prusa Connect');

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    createConnection.mutate(name.trim());
  }

  if (createConnection.isSuccess) {
    const { connection, key } = createConnection.data;
    return (
      <Modal
        title={`Connect ${connection.name}`}
        // A stray Escape would lose the code for good.
        closeOnEscape={false}
        onCancel={onClose}
        footer={<Button onClick={onClose}>Done</Button>}
      >
        <ConnectionCode code={toConnectionCode(workspaceId, key)} />
      </Modal>
    );
  }

  return (
    <Modal
      title="Add connection"
      onCancel={onClose}
      closeOnEscape={!createConnection.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={createConnection.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={createConnection.isPending}>
            {createConnection.isPending ? 'Adding…' : 'Add connection'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.body} onSubmit={handleSubmit}>
        <Field label="Name" hint="Shown with the prints it reports.">
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            autoComplete="off"
            pattern=".*\S.*"
            title="Give it a name"
            required
          />
        </Field>
        {createConnection.isError && <ErrorMessage message={createConnection.error.message} />}
      </form>
    </Modal>
  );
}

function ConnectionCode({ code }: { code: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<'yes' | 'failed'>();

  async function copy() {
    try {
      // Missing when the app is opened over plain HTTP.
      await navigator.clipboard.writeText(code);
      setCopied('yes');
    } catch {
      input.current?.focus();
      setCopied('failed');
    }
  }

  return (
    <div className={styles.body}>
      <div className={styles.code}>
        <Field label="Connection code" className={styles.field}>
          <TextInput
            ref={input}
            value={code}
            readOnly
            spellCheck={false}
            onFocus={(event) => event.target.select()}
          />
        </Field>
        <Button variant="secondary" onClick={() => void copy()}>
          {copied === 'yes' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {copied === 'failed' && <ErrorMessage message="Couldn't copy it. Copy the selected code." />}
      <Alert tone="warning">
        Copy it now and paste it in the other program. It isn&apos;t shown again, and whoever has it
        can load spools and report prints here.
      </Alert>
    </div>
  );
}
