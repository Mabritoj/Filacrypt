import { useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Radio } from '../../components/Radio';
import { Select } from '../../components/Select';
import type { DeletionImpactWorkspace, WorkspaceResolution } from '../../api/user';
import styles from './DeletionImpactModal.module.css';

export interface DeletionImpactModalProps {
  workspaces: DeletionImpactWorkspace[];
  onResolved: (resolutions: Record<string, WorkspaceResolution>) => void;
  onCancel: () => void;
}

export function DeletionImpactModal({
  workspaces,
  onResolved,
  onCancel,
}: DeletionImpactModalProps) {
  const [choices, setChoices] = useState<Record<string, WorkspaceResolution>>({});

  const allResolved = workspaces.every((workspace) => {
    const choice = choices[workspace.workspaceId];
    if (!choice) return false;
    if (choice.action === 'reassign') return choice.newOwnerId !== '';
    return true;
  });

  function setDelete(workspaceId: string) {
    setChoices((prev) => ({ ...prev, [workspaceId]: { action: 'delete' } }));
  }

  function setReassign(workspaceId: string, newOwnerId: string) {
    setChoices((prev) => ({ ...prev, [workspaceId]: { action: 'reassign', newOwnerId } }));
  }

  return (
    <ConfirmDialog
      title="Choose what happens to your workspaces"
      confirmLabel="Continue"
      confirmDisabled={!allResolved}
      onConfirm={() => onResolved(choices)}
      onCancel={onCancel}
      size="md"
    >
      <p>You own the following workspaces with other members. Choose what happens to each one.</p>

      {workspaces.map((workspace) => {
        const choice = choices[workspace.workspaceId];
        return (
          <fieldset key={workspace.workspaceId} className={styles.workspace}>
            <legend className={styles.workspaceName}>{workspace.name}</legend>

            <div className={styles.option}>
              <Radio
                name={`resolution-${workspace.workspaceId}`}
                onChange={() =>
                  setReassign(
                    workspace.workspaceId,
                    choice?.action === 'reassign' ? choice.newOwnerId : '',
                  )
                }
                checked={choice?.action === 'reassign'}
              >
                Reassign to
              </Radio>
              <Select
                aria-label={`New owner of ${workspace.name}`}
                size="sm"
                className={styles.select}
                disabled={choice?.action !== 'reassign'}
                value={choice?.action === 'reassign' ? choice.newOwnerId : ''}
                onChange={(event) => setReassign(workspace.workspaceId, event.target.value)}
              >
                <option value="" disabled>
                  Choose a member
                </option>
                {workspace.members.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.name} ({member.role})
                  </option>
                ))}
              </Select>
            </div>

            <div className={styles.option}>
              <Radio
                name={`resolution-${workspace.workspaceId}`}
                onChange={() => setDelete(workspace.workspaceId)}
                checked={choice?.action === 'delete'}
              >
                Delete this workspace for everyone
              </Radio>
            </div>
          </fieldset>
        );
      })}
    </ConfirmDialog>
  );
}
