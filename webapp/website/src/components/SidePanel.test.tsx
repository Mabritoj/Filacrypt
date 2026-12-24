import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SidePanel, type SidePanelProps } from './SidePanel';

function renderPanel(props: Partial<SidePanelProps> = {}) {
  const onClose = vi.fn();
  render(
    <SidePanel title="Edit spool" onClose={onClose} {...props}>
      <p>Fields</p>
    </SidePanel>,
  );
  return { onClose, panel: screen.getByRole('dialog', { name: 'Edit spool' }) };
}
const pressEscape = (panel: HTMLElement) =>
  fireEvent(panel, new Event('cancel', { cancelable: true }));

describe('SidePanel', () => {
  it('closes with its button and with Escape', () => {
    const { onClose, panel } = renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    pressEscape(panel);

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('ignores a backdrop click unless told otherwise', () => {
    const { onClose, panel } = renderPanel();
    fireEvent.click(panel);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a backdrop click when allowed, but not on one inside', () => {
    const { onClose, panel } = renderPanel({ closeOnBackdropClick: true });
    fireEvent.click(screen.getByText('Fields'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(panel);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open while closing is off', () => {
    const { onClose, panel } = renderPanel({ closeOnEscape: false });
    pressEscape(panel);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
  });

  it('announces an error', () => {
    renderPanel({ error: 'Could not save changes' });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save changes');
  });
});
