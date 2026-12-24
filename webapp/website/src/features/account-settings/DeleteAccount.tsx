import { useState } from 'react';
import { useDeleteAccount, useDeletionImpact, type WorkspaceResolution } from '../../api/user';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Text } from '../../components/Text';
import { TextInput } from '../../components/TextInput';
import { useSignOut } from '../../hooks/useSignOut';
import { DeletionImpactModal } from './DeletionImpactModal';
import styles from './DeleteAccount.module.css';

export interface DeleteAccountProps {
  email: string;
}

const normalize = (email: string) => email.trim().toLowerCase();

/**
 * Deletes the signed-in person's account. Someone who owns workspaces with
 * other members first chooses what happens to those.
 */
export function DeleteAccount({ email }: DeleteAccountProps) {
  const deleteAccount = useDeleteAccount();
  const signOut = useSignOut();
  const impact = useDeletionImpact();
  const [step, setStep] = useState<'closed' | 'workspaces' | 'confirm'>('closed');
  const [resolutions, setResolutions] = useState<Record<string, WorkspaceResolution>>({});
  const [typedEmail, setTypedEmail] = useState('');

  async function start() {
    const { data: workspaces } = await impact.refetch();
    if (!workspaces) return; // Shown through `impact.error`.
    setTypedEmail('');
    setResolutions({});
    setStep(workspaces.length > 0 ? 'workspaces' : 'confirm');
  }

  return (
    <Card as="section" tone="destructive" padding="lg" className={styles.card}>
      <div>
        <Text variant="title" as="h2" tone="destructive">
          Delete account
        </Text>
        <Text variant="meta" as="p" className={styles.meta}>
          Permanently removes your account and all data associated with it.
        </Text>
      </div>
      <Button variant="destructive" onClick={() => void start()} loading={impact.isFetching}>
        Delete account
      </Button>

      {impact.isError && <ErrorMessage message={impact.error.message} />}

      {step === 'workspaces' && impact.data && (
        <DeletionImpactModal
          workspaces={impact.data}
          onResolved={(chosen) => {
            setResolutions(chosen);
            setStep('confirm');
          }}
          onCancel={() => setStep('closed')}
        />
      )}

      {step === 'confirm' && (
        <ConfirmDialog
          title="Delete your account?"
          confirmLabel="Delete"
          pendingLabel="Deleting…"
          pending={deleteAccount.isPending}
          confirmDisabled={normalize(typedEmail) !== normalize(email)}
          error={deleteAccount.error?.message}
          onConfirm={() =>
            deleteAccount.mutate({ workspaceResolutions: resolutions }, { onSuccess: signOut })
          }
          onCancel={() => setStep('closed')}
        >
          <p>
            This can&apos;t be undone. Type <strong>{email}</strong> to confirm.
          </p>
          <Field label="Confirm email address">
            <TextInput
              value={typedEmail}
              onChange={(event) => setTypedEmail(event.target.value)}
              autoComplete="off"
            />
          </Field>
        </ConfirmDialog>
      )}
    </Card>
  );
}
