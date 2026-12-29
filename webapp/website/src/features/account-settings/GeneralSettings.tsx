import type { ReactNode } from 'react';
import type { User, UserPreferences, Workspace } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { NumberInput } from '../../components/NumberInput';
import { SegmentedControl, type SegmentedControlOption } from '../../components/SegmentedControl';
import { Text } from '../../components/Text';
import { DeleteAccount } from './DeleteAccount';
import { SettingsCard } from './SettingsCard';
import type { SettingsForm } from './useSettingsForm';
import styles from './GeneralSettings.module.css';

export interface GeneralSettingsProps {
  user: User;
  workspace: Workspace;
  form: SettingsForm;
}

/** The person's profile, how things are shown to them, and the workspace's defaults. */
export function GeneralSettings({ user, workspace, form }: GeneralSettingsProps) {
  const preferences = { ...user.preferences, ...form.preferenceEdits };

  function preference<Key extends Exclude<keyof UserPreferences, 'materialOrder'>>(
    key: Key,
    label: string,
    options: SegmentedControlOption<UserPreferences[Key]>[],
  ) {
    return (
      <SegmentedControl
        label={label}
        value={preferences[key]}
        onChange={(value) => form.editPreferences({ [key]: value })}
        options={options}
      />
    );
  }

  function inventoryDefault(
    key: 'lowStockThresholdG' | 'defaultDiameterMm' | 'defaultEmptySpoolWeightG',
    label: string,
    unit: string,
    step?: number,
  ) {
    return (
      <Field label={label} error={form.workspaceErrors[key]}>
        <NumberInput
          unit={unit}
          step={step}
          value={form.workspaceEdits[key] ?? workspace[key]}
          onChange={(event) => form.editWorkspace({ [key]: Number(event.target.value) })}
        />
      </Field>
    );
  }

  return (
    <>
      <SettingsCard title="Profile">
        <Avatar name={user.name} size="lg" className={styles.avatar} />
        <div className={styles.grid}>
          <ReadOnlyField label="Name">{user.name}</ReadOnlyField>
          <ReadOnlyField label="Username">{user.username}</ReadOnlyField>
          <ReadOnlyField label="Email" wide>
            <span className={styles.value}>{user.email}</span>
            {user.emailVerified && (
              <Badge tone="success" size="sm">
                ✓ Verified
              </Badge>
            )}
          </ReadOnlyField>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Units & display"
        description="How measurements and value appear throughout Filacrypt."
      >
        <div className={styles.grid}>
          {preference('weightUnit', 'Weight unit', [
            { value: 'g', label: 'Grams' },
            { value: 'kg', label: 'Kilograms' },
          ])}
          {preference('temperatureUnit', 'Temperature', [
            { value: 'C', label: '°C' },
            { value: 'F', label: '°F' },
          ])}
          {preference('lengthUnit', 'Length', [
            { value: 'm', label: 'Meters' },
            { value: 'ft', label: 'Feet' },
          ])}
          {preference('currency', 'Currency', [
            { value: 'USD', label: 'USD $' },
            { value: 'EUR', label: 'EUR €' },
            { value: 'GBP', label: 'GBP £' },
          ])}
          {preference('theme', 'Theme', [
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
          ])}
          {preference('defaultEntryMode', 'Default spool entry', [
            { value: 'nfc', label: 'NFC scan' },
            { value: 'manual', label: 'Manual entry' },
          ])}
        </div>
      </SettingsCard>

      <SettingsCard
        title="Inventory defaults"
        description="Pre-filled when adding spools and used for alerts."
      >
        <div className={styles.grid}>
          {inventoryDefault('lowStockThresholdG', 'Low-stock alert below', 'grams')}
          {inventoryDefault('defaultDiameterMm', 'Default diameter', 'mm', 0.05)}
          {inventoryDefault('defaultEmptySpoolWeightG', 'Default empty spool weight', 'grams')}
        </div>
      </SettingsCard>

      {form.error && <ErrorMessage message={form.error} />}
      <div className={styles.saveBar}>
        <Button variant="ghost" onClick={form.cancel}>
          Cancel
        </Button>
        <Button onClick={() => void form.save()} loading={form.isSaving}>
          {form.isSaving ? 'Saving…' : form.justSaved ? 'Saved' : 'Save changes'}
        </Button>
      </div>

      <DeleteAccount email={user.email} />
    </>
  );
}

interface ReadOnlyFieldProps {
  label: string;
  /** Span both grid columns. */
  wide?: boolean;
  children: ReactNode;
}

/** A labelled value styled like a disabled input -- profile details aren't editable here. */
function ReadOnlyField({ label, wide, children }: ReadOnlyFieldProps) {
  return (
    <div className={wide ? `${styles.readOnly} ${styles.wide}` : styles.readOnly}>
      <Text variant="eyebrow" className={styles.readOnlyLabel}>
        {label}
      </Text>
      <div className={styles.readOnlyValue}>{children}</div>
    </div>
  );
}
