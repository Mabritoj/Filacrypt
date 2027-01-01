import { useId, type ReactNode } from 'react';
import type { ProjectFile } from '../../api/types';
import { TabPanel, Tabs } from '../../components/Tabs';
import { Text } from '../../components/Text';
import { ModelSection, type ModelSectionProps } from './model/ModelSection';
import styles from './ProjectPage.module.css';

export type FilesTab = 'view' | 'files';

export interface FilesPaneProps extends Omit<ModelSectionProps, 'files' | 'file'> {
  /** How many files the project has. */
  fileCount: number;
  /** Those that can be shown in 3D. Without any, there are only the files. */
  models: ProjectFile[];
  openModel?: ProjectFile;
  tab: FilesTab;
  onTabChange: (tab: FilesTab) => void;
  addButton: ReactNode;
  /** The list of files. */
  children: ReactNode;
}

/** The files of a project, on a tab beside what they look like in 3D. */
export function FilesPane({
  fileCount,
  models,
  openModel,
  tab,
  onTabChange,
  addButton,
  children,
  ...section
}: FilesPaneProps) {
  const id = useId();

  if (!openModel) {
    return (
      <div className={styles.pane}>
        <div className={styles.heading}>
          <Text variant="h2">Files</Text>
          {addButton}
        </div>
        <div>{children}</div>
      </div>
    );
  }

  return (
    <div className={styles.pane}>
      <Tabs
        id={id}
        aria-label="Files"
        tabs={[
          { id: 'view', label: '3D view' },
          { id: 'files', label: `Files (${fileCount})` },
        ]}
        activeId={tab}
        onChange={(next) => onTabChange(next as FilesTab)}
        actions={addButton}
      />
      {/* Kept, or going back to it would download the model again. */}
      <TabPanel tabsId={id} tabId="view" hidden={tab !== 'view'}>
        <ModelSection {...section} files={models} file={openModel} />
      </TabPanel>
      <TabPanel tabsId={id} tabId="files" hidden={tab !== 'files'}>
        {children}
      </TabPanel>
    </div>
  );
}
