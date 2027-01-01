import { describe, expect, it, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../test/helpers';
import { TabPanel, Tabs } from './Tabs';

describe('Tabs', () => {
  const tabs = [
    { id: 'general', label: 'General' },
    { id: 'members', label: 'Members' },
  ];

  it('marks the active tab as selected', () => {
    renderWithProviders(<Tabs tabs={tabs} activeId="general" onChange={vi.fn()} />);

    expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Members' })).toHaveAttribute('aria-selected', 'false');
  });

  it('brings an open tab that is past the edge into view', () => {
    const boxes: Record<string, [number, number]> = { tablist: [0, 100], tab: [80, 150] };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const [left, right] = boxes[this.getAttribute('role') ?? ''] ?? [0, 0];
      return new DOMRect(left, 0, right - left, 20);
    });
    renderWithProviders(<Tabs tabs={tabs} activeId="members" onChange={vi.fn()} />);

    expect(screen.getByRole('tablist').scrollLeft).toBe(50);
  });

  it('calls onChange with the clicked tab id', () => {
    const onChange = vi.fn();
    renderWithProviders(<Tabs tabs={tabs} activeId="general" onChange={onChange} />);

    fireEvent.click(screen.getByRole('tab', { name: 'Members' }));
    expect(onChange).toHaveBeenCalledWith('members');
  });

  it('switches tabs with the arrow keys and makes only the active tab a tab stop', () => {
    const onChange = vi.fn();
    renderWithProviders(<Tabs tabs={tabs} activeId="general" onChange={onChange} />);

    const general = screen.getByRole('tab', { name: 'General' });
    expect(general).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Members' })).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(general, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('members');
  });

  it('links tabs to their panel when given an id', () => {
    renderWithProviders(
      <>
        <Tabs id="account" tabs={tabs} activeId="general" onChange={vi.fn()} />
        <TabPanel tabsId="account" tabId="general">
          General settings
        </TabPanel>
      </>,
    );

    const panel = screen.getByRole('tabpanel', { name: 'General' });
    expect(panel).toHaveTextContent('General settings');
    expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-controls', panel.id);
  });

  it('can keep the panel of a tab that isn’t open, out of sight', () => {
    renderWithProviders(
      <>
        <Tabs id="account" tabs={tabs} activeId="general" onChange={vi.fn()} />
        <TabPanel tabsId="account" tabId="members" hidden>
          Member list
        </TabPanel>
      </>,
    );

    expect(screen.getByText('Member list')).not.toBeVisible();
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
  });

  it('has its actions beside the tabs, not among them', () => {
    renderWithProviders(
      <Tabs tabs={tabs} activeId="general" onChange={vi.fn()} actions={<button>Invite</button>} />,
    );

    expect(screen.getByRole('tablist')).not.toContainElement(
      screen.getByRole('button', { name: 'Invite' }),
    );
  });
});
