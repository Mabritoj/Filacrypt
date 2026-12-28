import { useState } from 'react';
import { splitError } from '../../api/client';
import { useUpdateUserPreferences } from '../../api/user';
import { useUpdateWorkspace, type UpdateWorkspaceInput } from '../../api/workspace';
import type { UserPreferences } from '../../api/types';

const WORKSPACE_FIELDS = [
  'lowStockThresholdG',
  'defaultDiameterMm',
  'defaultEmptySpoolWeightG',
] as const;

const isEdited = (edits: object) => Object.keys(edits).length > 0;

/**
 * The General tab's unsaved changes. Only what was edited is kept, on top of
 * the saved settings, so saving never puts back a setting that was changed
 * elsewhere in the meantime (the theme, from the profile menu).
 */
export function useSettingsForm(workspaceId: string) {
  const updatePreferences = useUpdateUserPreferences();
  const updateWorkspace = useUpdateWorkspace(workspaceId);
  const [preferenceEdits, setPreferenceEdits] = useState<Partial<UserPreferences>>({});
  const [workspaceEdits, setWorkspaceEdits] = useState<UpdateWorkspaceInput>({});
  const [justSaved, setJustSaved] = useState(false);

  const { fields: workspaceErrors, message } = splitError(updateWorkspace.error, WORKSPACE_FIELDS);

  /** What was wrong may not be any more. */
  function forgetWorkspaceError() {
    if (updateWorkspace.error) updateWorkspace.reset();
  }

  async function savePreferences() {
    if (!isEdited(preferenceEdits)) return;
    await updatePreferences.mutateAsync(preferenceEdits);
    setPreferenceEdits({});
  }

  async function saveWorkspace() {
    if (!isEdited(workspaceEdits)) return;
    await updateWorkspace.mutateAsync(workspaceEdits);
    setWorkspaceEdits({});
  }

  return {
    preferenceEdits,
    workspaceEdits,
    workspaceErrors,
    editPreferences: (edits: Partial<UserPreferences>) =>
      setPreferenceEdits((current) => ({ ...current, ...edits })),
    editWorkspace: (edits: UpdateWorkspaceInput) => {
      setWorkspaceEdits((current) => ({ ...current, ...edits }));
      forgetWorkspaceError();
    },
    cancel: () => {
      setPreferenceEdits({});
      setWorkspaceEdits({});
      updatePreferences.reset();
      updateWorkspace.reset();
    },
    save: async () => {
      try {
        await Promise.all([savePreferences(), saveWorkspace()]);
      } catch {
        return; // Shown through `error`.
      }
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
    },
    isSaving: updatePreferences.isPending || updateWorkspace.isPending,
    justSaved,
    error: updatePreferences.error?.message ?? message,
  };
}

export type SettingsForm = ReturnType<typeof useSettingsForm>;
