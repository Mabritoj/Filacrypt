import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { targetIndex, useSectionDrag } from './useSectionDrag';

const HEIGHT = 100;
const GAP = 20;
const STEP = HEIGHT + GAP;

function List({ keys, onReorder }: { keys: string[]; onReorder: (keys: string[]) => void }) {
  const { sectionProps } = useSectionDrag({ keys, onReorder });
  return (
    <ul>
      {keys.map((key) => {
        const { ref, dragState, style, onPointerDown } = sectionProps(key);
        return (
          <li key={key} ref={ref} style={style} data-state={dragState}>
            <button onPointerDown={onPointerDown}>{key}</button>
          </li>
        );
      })}
    </ul>
  );
}

/** jsdom has no PointerEvent, so fireEvent's own helpers drop the coordinates. */
function pointer(type: string, target: Element | Window, clientY = 0) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY });
  fireEvent(target, Object.assign(event, { pointerId: 1 }));
}

const states = () => screen.getAllByRole('listitem').map((item) => item.dataset.state);
const item = (key: string) => screen.getByRole('button', { name: key }).closest('li')!;

describe('useSectionDrag', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('scrollBy', vi.fn());
    // jsdom has no layout, so sections get a fixed one.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const index = [...(this.parentElement?.children ?? [])].indexOf(this);
      return new DOMRect(0, 200 + index * STEP, 300, HEIGHT);
    });
  });

  it('follows the pointer, slides the others aside, and reorders on release', () => {
    const onReorder = vi.fn();
    render(<List keys={['PLA', 'PC', 'PETG']} onReorder={onReorder} />);

    pointer('pointerdown', screen.getByText('PETG'), 450);
    pointer('pointermove', window, 450 - 2 * STEP);
    expect(states()).toEqual(['aside', 'aside', 'held']);
    expect(item('PETG').style.getPropertyValue('--drag-offset')).toBe(`${-2 * STEP}px`);
    expect(item('PLA').style.getPropertyValue('--aside-offset')).toBe(`${STEP}px`);

    pointer('pointerup', window);
    expect(states()).toEqual(['aside', 'aside', 'settling']);
    expect(onReorder).not.toHaveBeenCalled();
    act(() => vi.runAllTimers());

    expect(onReorder).toHaveBeenCalledExactlyOnceWith(['PETG', 'PLA', 'PC']);
    expect(states()).toEqual(['idle', 'idle', 'idle']);
  });

  it('scrolls at the screen edge, but only towards where it is being dragged', () => {
    render(<List keys={['PLA', 'PC']} onReorder={vi.fn()} />);
    const nearBottom = window.innerHeight - 30;

    pointer('pointerdown', screen.getByText('PC'), nearBottom);
    pointer('pointermove', window, nearBottom - 10);
    act(() => vi.advanceTimersByTime(100));
    expect(window.scrollBy).not.toHaveBeenCalled();

    pointer('pointermove', window, nearBottom + 10);
    act(() => vi.advanceTimersByTime(100));
    expect(window.scrollBy).toHaveBeenCalled();
    expect(vi.mocked(window.scrollBy).mock.calls[0][1]).toBeGreaterThan(0);

    fireEvent.keyDown(window, { key: 'Escape' });
    act(() => vi.runAllTimers());
  });

  it('does not count the click that ends a drag as a click', () => {
    render(<List keys={['PLA', 'PC']} onReorder={vi.fn()} />);
    const clicked = vi.fn();
    screen.getByText('PC').addEventListener('click', clicked);

    pointer('pointerdown', screen.getByText('PC'), 330);
    pointer('pointermove', window, 330 - STEP);
    pointer('pointerup', window);
    fireEvent.click(screen.getByText('PC'));
    expect(clicked).not.toHaveBeenCalled();

    act(() => vi.runAllTimers());
    fireEvent.click(screen.getByText('PC'));
    expect(clicked).toHaveBeenCalledOnce();
  });

  it('is not disturbed by a second finger', () => {
    const onReorder = vi.fn();
    render(<List keys={['PLA', 'PC']} onReorder={onReorder} />);
    const otherFinger = (type: string, clientY: number) =>
      fireEvent(window, Object.assign(new MouseEvent(type, { clientY }), { pointerId: 2 }));

    pointer('pointerdown', screen.getByText('PC'), 330);
    pointer('pointermove', window, 330 - STEP);
    otherFinger('pointermove', 330);
    otherFinger('pointerup', 330);
    otherFinger('pointercancel', 330);
    expect(states()).toEqual(['aside', 'held']);

    pointer('pointerup', window);
    act(() => vi.runAllTimers());
    expect(onReorder).toHaveBeenCalledExactlyOnceWith(['PC', 'PLA']);
  });

  it('leaves a plain click alone', () => {
    const onReorder = vi.fn();
    render(<List keys={['PLA', 'PC']} onReorder={onReorder} />);

    pointer('pointerdown', screen.getByText('PC'), 330);
    pointer('pointermove', window, 328);
    expect(states()).toEqual(['idle', 'idle']);
    pointer('pointerup', window);
    act(() => vi.runAllTimers());
    expect(onReorder).not.toHaveBeenCalled();
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['an interruption', () => pointer('pointercancel', window)],
  ])('goes back where it came from on %s', (_name, cancel) => {
    const onReorder = vi.fn();
    render(<List keys={['PLA', 'PC']} onReorder={onReorder} />);

    pointer('pointerdown', screen.getByText('PC'), 330);
    pointer('pointermove', window, 330 - STEP);
    cancel();
    act(() => vi.runAllTimers());

    expect(onReorder).not.toHaveBeenCalled();
    expect(states()).toEqual(['idle', 'idle']);
  });
});

describe('targetIndex', () => {
  // A tall section between two short ones.
  const layout = { tops: [0, 120, 740], heights: [100, 600, 100], gap: 20 };

  it('stays put for a small move', () => {
    expect(targetIndex(layout, 2, -50)).toBe(2);
    expect(targetIndex(layout, 0, 60)).toBe(0);
  });

  it('passes a tall section without crossing all of it', () => {
    expect(targetIndex(layout, 2, -110)).toBe(1);
    expect(targetIndex(layout, 0, 110)).toBe(1);
  });

  it('reaches both ends', () => {
    expect(targetIndex(layout, 2, -740)).toBe(0);
    expect(targetIndex(layout, 0, 740)).toBe(2);
  });
});
