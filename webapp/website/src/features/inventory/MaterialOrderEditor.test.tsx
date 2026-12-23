import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MaterialOrderEditor, type MaterialOrderEditorProps } from './MaterialOrderEditor';

const ROW_STEP = 60;

function setup(props: Partial<MaterialOrderEditorProps> = {}) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  render(
    <MaterialOrderEditor
      materials={[
        { materialType: 'PLA', count: 3, remainingWeightG: 1 },
        { materialType: 'PETG', count: 2, remainingWeightG: 1 },
        { materialType: 'ASA', count: 2, remainingWeightG: 1 },
      ]}
      savedOrder={[]}
      isSaving={false}
      hasError={false}
      onSave={onSave}
      onCancel={onCancel}
      {...props}
    />,
  );
  return { onSave, onCancel };
}

function rows() {
  return screen.getAllByRole('listitem').map((row) => row.textContent?.match(/^[A-Z]+/)?.[0]);
}

/** jsdom has no PointerEvent, so fireEvent's own helpers drop the coordinates. */
function pointer(type: string, target: HTMLElement, clientY = 0) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY });
  fireEvent(target, Object.assign(event, { pointerId: 1 }));
}

/** jsdom has no layout or pointer capture, so rows get a fixed height here. */
function stubLayout() {
  HTMLElement.prototype.setPointerCapture = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const index = [...(this.parentElement?.children ?? [])].indexOf(this);
    return new DOMRect(0, index * ROW_STEP, 300, 52);
  });
}

describe('MaterialOrderEditor', () => {
  afterEach(() => vi.restoreAllMocks());

  it('moves a material with its buttons, keeping focus on the button', () => {
    setup();
    const up = screen.getByRole('button', { name: 'Move PETG up' });
    up.focus();
    fireEvent.click(up);

    expect(rows()).toEqual(['PETG', 'PLA', 'ASA']);
    expect(screen.getByRole('button', { name: 'Move PETG up' })).toHaveFocus();
    expect(screen.getByText('PETG is now 1 of 3')).toBeInTheDocument();

    // Already first: nothing happens.
    fireEvent.click(screen.getByRole('button', { name: 'Move PETG up' }));
    expect(rows()).toEqual(['PETG', 'PLA', 'ASA']);
  });

  it('drags a material by its handle and saves on Done', () => {
    stubLayout();
    const { onSave } = setup();
    const handle = screen.getByTestId('drag-ASA');

    pointer('pointerdown', handle, 140);
    pointer('pointermove', handle, 140 - ROW_STEP);
    expect(rows()).toEqual(['PLA', 'ASA', 'PETG']);
    // Past the top of the list, it stops at the first slot.
    pointer('pointermove', handle, -500);
    pointer('pointerup', handle);
    expect(rows()).toEqual(['ASA', 'PLA', 'PETG']);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSave).toHaveBeenCalledWith(['ASA', 'PLA', 'PETG']);
  });

  it('puts the row back when the drag is interrupted', () => {
    stubLayout();
    setup();
    const handle = screen.getByTestId('drag-PLA');
    pointer('pointerdown', handle, 20);
    pointer('pointermove', handle, 20 + ROW_STEP);
    expect(rows()).toEqual(['PETG', 'PLA', 'ASA']);

    pointer('pointercancel', handle);
    expect(rows()).toEqual(['PLA', 'PETG', 'ASA']);
  });

  it('closes without saving when nothing moved', () => {
    const { onSave, onCancel } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalled();
  });

  it('offers the automatic order only when there is a saved one to undo', () => {
    const { onSave } = setup({ savedOrder: ['PETG'] });
    fireEvent.click(screen.getByRole('button', { name: 'Use automatic order' }));
    expect(onSave).toHaveBeenCalledWith([]);
  });

  it('has no automatic order button without a saved order', () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Use automatic order' })).not.toBeInTheDocument();
  });
});
