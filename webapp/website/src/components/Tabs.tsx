import { useEffect, useRef, type ReactNode } from 'react';
import { useRovingSelection } from '../hooks/useRovingSelection';
import styles from './Tabs.module.css';

export interface TabItem {
  id: string;
  label: string;
}

export interface TabsProps {
  tabs: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  /**
   * Ties each tab to its panel: pass the same value to the matching
   * `<TabPanel tabsId>`. Without it the tabs still work, just unlinked.
   */
  id?: string;
  /** On the same line, at the other end: what there is to do with what the tabs show. */
  actions?: ReactNode;
  /** Accessible name for the tab list, when the page heading doesn't already give context. */
  'aria-label'?: string;
}

const tabId = (tabsId: string, id: string) => `${tabsId}-tab-${id}`;
const panelId = (tabsId: string, id: string) => `${tabsId}-panel-${id}`;

/**
 * A tab list. Tab reaches the active tab; Left/Right/Home/End switch tabs
 * (selection follows focus). Render the active panel with TabPanel.
 */
export function Tabs({
  tabs,
  activeId,
  onChange,
  id,
  actions,
  'aria-label': ariaLabel,
}: TabsProps) {
  const { onKeyDown, itemProps } = useRovingSelection(
    tabs.map((tab) => tab.id),
    activeId,
    onChange,
    'horizontal',
  );

  // On a phone the open tab can be past the edge. Only the list moves, never the page.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const open = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !open) return;
    const listBox = list.getBoundingClientRect();
    const tabBox = open.getBoundingClientRect();
    if (tabBox.left < listBox.left) list.scrollLeft -= listBox.left - tabBox.left;
    if (tabBox.right > listBox.right) list.scrollLeft += tabBox.right - listBox.right;
  }, [activeId]);

  return (
    <div className={styles.bar}>
      <div
        ref={listRef}
        className={styles.tablist}
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={id && tabId(id, tab.id)}
            aria-controls={id && panelId(id, tab.id)}
            aria-selected={tab.id === activeId}
            className={styles.tab}
            onClick={() => onChange(tab.id)}
            {...itemProps(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {actions}
    </div>
  );
}

export interface TabPanelProps {
  /** The `id` given to the Tabs this panel belongs to. */
  tabsId: string;
  /** The tab this panel shows. */
  tabId: string;
  /** For a panel that is kept while another tab is open, because it's slow to build again. */
  hidden?: boolean;
  children: ReactNode;
}

/** The content for one tab. Render only the active tab's panel, or hide the others. */
export function TabPanel({ tabsId, tabId: id, hidden, children }: TabPanelProps) {
  return (
    <div
      role="tabpanel"
      hidden={hidden}
      id={panelId(tabsId, id)}
      aria-labelledby={tabId(tabsId, id)}
      // Lets keyboard users move from the tab straight into panels whose
      // first content isn't focusable (per the ARIA tabs pattern).
      tabIndex={0}
    >
      {children}
    </div>
  );
}
