import { useId } from 'react';
import { useNotificationSettings, useUpdateNotificationSetting } from '../../api/notifications';
import type { NotificationKind, Workspace } from '../../api/types';
import { usePreferences } from '../../api/user';
import { ErrorMessage } from '../../components/ErrorMessage';
import { LoadingSpool } from '../../components/LoadingSpool';
import { Switch } from '../../components/Switch';
import { Text } from '../../components/Text';
import { canFilament } from '../../utils/permissions';
import { formatWeight } from '../../utils/units';
import { SettingsCard } from './SettingsCard';
import styles from './NotificationsSection.module.css';

export interface NotificationsSectionProps {
  workspace: Workspace;
}

/** Which kinds of notification this person gets. Each switch saves by itself. */
export function NotificationsSection({ workspace }: NotificationsSectionProps) {
  const { weightUnit } = usePreferences();
  const { data: settings, isLoadingError, refetch } = useNotificationSettings();
  const update = useUpdateNotificationSetting();

  // Only those who can do something about a print hear about it.
  const canUpdate = canFilament(workspace, 'update');
  const threshold = formatWeight(workspace.lowStockThresholdG, weightUnit);

  const setting = (kind: NotificationKind, label: string, when: string) =>
    settings && (
      <SettingSwitch
        label={label}
        when={when}
        on={settings[kind]}
        onChange={(on) => update.mutate({ kind, on })}
      />
    );

  return (
    <SettingsCard
      title="Notifications"
      description="What the bell at the top tells you about. This is for you only, and saved right away."
    >
      {isLoadingError && (
        <ErrorMessage
          message="Your notification settings didn't load."
          onRetry={() => void refetch()}
        />
      )}
      {!settings && !isLoadingError && <LoadingSpool message="Loading your settings…" size="sm" />}
      {update.error && <ErrorMessage message={update.error.message} />}
      <ul className={styles.list}>
        {canUpdate &&
          setting(
            'needs_spool',
            'A print needs a spool',
            "When a print is recorded and Filacrypt doesn't know which spool it used.",
          )}
        {setting(
          'low_stock',
          'Spool running low',
          `When a print takes a spool below the workspace's low-stock alert, now ${threshold}.`,
        )}
        {canUpdate &&
          setting(
            'check_print',
            'Check a print',
            'When the spool was changed during a print, or the printer restarted or reported another material.',
          )}
      </ul>
    </SettingsCard>
  );
}

interface SettingSwitchProps {
  label: string;
  when: string;
  on: boolean;
  onChange: (on: boolean) => void;
}

function SettingSwitch({ label, when, on, onChange }: SettingSwitchProps) {
  const whenId = useId();
  return (
    <li className={styles.setting}>
      <Switch
        className={styles.switch}
        checked={on}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={whenId}
      >
        {label}
      </Switch>
      <Text variant="meta" as="p" id={whenId} className={styles.when}>
        {when}
      </Text>
    </li>
  );
}
