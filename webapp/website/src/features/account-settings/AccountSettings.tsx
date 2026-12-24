import { useState } from 'react';
import { useUser } from '../../api/user';
import { useWorkspace } from '../../api/workspace';
import { AppHeader } from '../../components/AppHeader';
import { Breadcrumb } from '../../components/Breadcrumb';
import { LoadingSpool } from '../../components/LoadingSpool';
import { PageShell } from '../../components/PageShell';
import { TabPanel, Tabs } from '../../components/Tabs';
import { Text } from '../../components/Text';
import { useWorkspaceId } from '../../hooks/useWorkspaceId';
import { GeneralSettings } from './GeneralSettings';
import { MembersSection } from './MembersSection';
import { useSettingsForm } from './useSettingsForm';
import styles from './AccountSettings.module.css';

const TABS = [
  { id: 'general', label: 'General' },
  { id: 'members', label: 'Members' },
];

export function AccountSettings() {
  const workspaceId = useWorkspaceId() ?? '';
  const { data: user } = useUser();
  const { data: workspace } = useWorkspace(workspaceId);
  // Held here, so unsaved changes survive a look at the other tab.
  const form = useSettingsForm(workspaceId);
  const [activeTab, setActiveTab] = useState('general');

  const header = (
    <AppHeader
      breadcrumb={
        <Breadcrumb
          items={[{ label: 'Inventory', to: '/inventory' }, { label: 'Account settings' }]}
        />
      }
    />
  );

  if (!user || !workspace) {
    return (
      <PageShell centered header={header}>
        <LoadingSpool message="Loading…" />
      </PageShell>
    );
  }

  return (
    <PageShell header={header}>
      <Text variant="h1">Account settings</Text>
      <Text tone="muted" className={styles.subtitle}>
        Manage your profile and printing preferences.
      </Text>

      <Tabs id="account-settings" tabs={TABS} activeId={activeTab} onChange={setActiveTab} />

      <TabPanel tabsId="account-settings" tabId={activeTab}>
        {activeTab === 'general' ? (
          <GeneralSettings user={user} workspace={workspace} form={form} />
        ) : (
          <MembersSection workspaceId={workspaceId} callerRole={workspace.callerRole ?? 'member'} />
        )}
      </TabPanel>
    </PageShell>
  );
}
