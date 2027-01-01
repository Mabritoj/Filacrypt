import { useSearchParams } from 'react-router-dom';
import { useUser } from '../../api/user';
import { useWorkspace } from '../../api/workspace';
import { AppHeader } from '../../components/AppHeader';
import { LoadError } from '../../components/LoadError';
import { LoadingSpool } from '../../components/LoadingSpool';
import { PageShell } from '../../components/PageShell';
import { TabPanel, Tabs } from '../../components/Tabs';
import { Text } from '../../components/Text';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { retryFailed } from '../../utils/retryFailed';
import { ConnectionsSection } from './ConnectionsSection';
import { GeneralSettings } from './GeneralSettings';
import { MembersSection } from './MembersSection';
import { NotificationsSection } from './NotificationsSection';
import { useSettingsForm } from './useSettingsForm';
import styles from './AccountSettings.module.css';

const TABS = [
  { id: 'general', label: 'General' },
  { id: 'members', label: 'Members' },
  { id: 'notifications', label: 'Notifications' },
];
const CONNECTIONS_TAB = { id: 'connections', label: 'Connections' };

export function AccountSettings() {
  const workspaceId = useWorkspaceId() ?? '';
  const userQuery = useUser();
  const workspaceQuery = useWorkspace(workspaceId);
  const { data: user } = userQuery;
  const { data: workspace } = workspaceQuery;
  // Held here, so unsaved changes survive a look at the other tab.
  const form = useSettingsForm(workspaceId);
  // In the address, so the notification list can link to its settings.
  const [params, setParams] = useSearchParams();

  const header = <AppHeader />;

  if (userQuery.isLoadingError || workspaceQuery.isLoadingError) {
    return (
      <PageShell centered header={header}>
        <LoadError
          message="Your settings didn't load."
          onRetry={() => retryFailed([userQuery, workspaceQuery])}
        />
      </PageShell>
    );
  }

  if (!user || !workspace) {
    return (
      <PageShell centered header={header}>
        <LoadingSpool message="Loading…" />
      </PageShell>
    );
  }

  const callerRole = workspace.callerRole ?? 'member';
  const tabs = callerRole === 'member' ? TABS : [...TABS, CONNECTIONS_TAB];
  const activeTab = tabs.find(({ id }) => id === params.get('tab'))?.id ?? 'general';

  return (
    <PageShell header={header}>
      <Text variant="h1">Account settings</Text>
      <Text tone="muted" className={styles.subtitle}>
        Manage your profile and printing preferences.
      </Text>

      <Tabs
        id="account-settings"
        tabs={tabs}
        activeId={activeTab}
        onChange={(tab) => setParams({ tab }, { replace: true })}
      />

      <TabPanel tabsId="account-settings" tabId={activeTab}>
        {activeTab === 'general' && (
          <GeneralSettings user={user} workspace={workspace} form={form} />
        )}
        {activeTab === 'members' && (
          <MembersSection workspaceId={workspaceId} callerRole={callerRole} />
        )}
        {activeTab === 'notifications' && <NotificationsSection workspace={workspace} />}
        {activeTab === 'connections' && <ConnectionsSection workspaceId={workspaceId} />}
      </TabPanel>
    </PageShell>
  );
}
