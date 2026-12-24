import { useState } from 'react';
import { useUpdateUserPreferences } from '../../api/user';
import { useUpdateWorkspace, type UpdateWorkspaceInput } from '../../api/workspace';
import type { UserPreferences } from '../../api/types';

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
    editPreferences: (edits: Partial<UserPreferences>) =>
      setPreferenceEdits((current) => ({ ...current, ...edits })),
    editWorkspace: (edits: UpdateWorkspaceInput) =>
      setWorkspaceEdits((current) => ({ ...current, ...edits })),
    cancel: () => {
      setPreferenceEdits({});
      setWorkspaceEdits({});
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
    error: updatePreferences.error ?? updateWorkspace.error,
  };
}

export type SettingsForm = ReturnType<typeof useSettingsForm>;
