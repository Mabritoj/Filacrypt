import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { flushSync } from 'react-dom';

/** Movement before a press counts as a drag, so a tap still opens the menu. */
const DRAG_THRESHOLD_PX = 5;
/** How far the held section reaches into a neighbour before they trade places. */
const SWAP_DEPTH_PX = 80;
/** Holding this close to the top or bottom of the screen scrolls the page. Reaches past the header. */
const SCROLL_EDGE_PX = 120;
const MAX_SCROLL_STEP_PX = 16;
/** Matches the transition in SpoolSection.module.css. */
const SLIDE_MS = 220;
const SLIDE_EASING = 'cubic-bezier(0.2, 0, 0, 1)';

interface ActiveDrag {
  key: string;
  from: number;
  to: number;
  settling: boolean;
}

/** Where every section sat when the drag began, in page coordinates. */
interface Layout {
  tops: number[];
  heights: number[];
  gap: number;
}

export interface SectionDragProps {
  ref: (element: HTMLElement | null) => void;
  dragState: 'held' | 'settling' | 'aside' | 'idle';
  /** Moves a section out of the held one's way. */
  style: CSSProperties | undefined;
  onPointerDown: (event: ReactPointerEvent) => void;
}

export interface UseSectionDragOptions {
  /** The draggable sections, in their current order. */
  keys: string[];
  onReorder: (keys: string[]) => void;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * Where the held section would land. It compares against the layout as it was
 * at the start, not the shifted one on screen, so sections of very different
 * heights never flicker back and forth.
 */
export function targetIndex({ tops, heights }: Layout, from: number, offset: number): number {
  const top = tops[from] + offset;
  const bottom = top + heights[from];
  const depth = (index: number) => Math.min(heights[index] / 2, SWAP_DEPTH_PX);

  let to = from;
  while (to > 0 && top < tops[to - 1] + heights[to - 1] - depth(to - 1)) to -= 1;
  if (to !== from) return to;
  while (to < tops.length - 1 && bottom > tops[to + 1] + depth(to + 1)) to += 1;
  return to;
}

/**
 * Drag-to-reorder for the inventory's sections. The DOM keeps its order until
 * the drop: the held section follows the pointer and the others slide aside
 * with transforms, then everything lands where it already appears to be.
 */
export function useSectionDrag({ keys, onReorder }: UseSectionDragOptions) {
  const [drag, setDrag] = useState<ActiveDrag | null>(null);
  const [shift, setShift] = useState(0);
  const elements = useRef(new Map<string, HTMLElement>());
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => () => stopRef.current?.(), []);

  function measure(): Layout {
    const boxes = keys.map((key) => elements.current.get(key)!.getBoundingClientRect());
    const tops = boxes.map((box) => box.top + window.scrollY);
    const heights = boxes.map((box) => box.height);
    return { tops, heights, gap: tops[1] - tops[0] - heights[0] };
  }

  function press(event: ReactPointerEvent, key: string) {
    if (event.button !== 0 || keys.length < 2 || stopRef.current) return;
    const element = elements.current.get(key);
    if (!element) return;

    const { pointerId } = event;
    const from = keys.indexOf(key);
    const startClientY = event.clientY;
    const startY = startClientY + window.scrollY;
    const listeners = new AbortController();
    const { signal } = listeners;
    let clientY = startClientY;
    let layout: Layout | null = null;
    let to = from;
    let frame = 0;
    let settleTimer = 0;

    const stop = () => {
      listeners.abort();
      cancelAnimationFrame(frame);
      clearTimeout(settleTimer);
      stopRef.current = null;
    };
    stopRef.current = stop;

    const follow = () => {
      if (!layout) return;
      const last = keys.length - 1;
      const lowest = layout.tops[0] - layout.tops[from];
      const highest =
        layout.tops[last] + layout.heights[last] - layout.tops[from] - layout.heights[from];
      const offset = Math.min(Math.max(clientY + window.scrollY - startY, lowest), highest);
      element.style.setProperty('--drag-offset', `${offset}px`);
      const next = targetIndex(layout, from, offset);
      if (next !== to) {
        to = next;
        setDrag({ key, from, to, settling: false });
      }
    };

    const scrollAtEdges = () => {
      // Only towards where it's being dragged: a section picked up near the
      // bottom of the screen shouldn't scroll away while it's moved up.
      const above = clientY < startClientY ? SCROLL_EDGE_PX - clientY : 0;
      const below = clientY > startClientY ? clientY - (window.innerHeight - SCROLL_EDGE_PX) : 0;
      const past = Math.max(below, 0) - Math.max(above, 0);
      if (past !== 0) {
        const step = (past / SCROLL_EDGE_PX) * MAX_SCROLL_STEP_PX;
        window.scrollBy(0, Math.max(-MAX_SCROLL_STEP_PX, Math.min(step, MAX_SCROLL_STEP_PX)));
        follow();
      }
      frame = requestAnimationFrame(scrollAtEdges);
    };

    const lift = () => {
      layout = measure();
      element.style.setProperty('--drag-offset', '0px');
      setShift(layout.heights[from] + layout.gap);
      setDrag({ key, from, to: from, settling: false });
      frame = requestAnimationFrame(scrollAtEdges);
      // The pointer ends up over the grip it started on, which would open its menu.
      const swallow = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      window.addEventListener('click', swallow, { capture: true });
      signal.addEventListener('abort', () =>
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 60),
      );
    };

    const drop = (target: number) => {
      if (!layout) {
        stop();
        return;
      }
      const { tops, heights } = layout;
      const restingTop =
        target > from ? tops[target] + heights[target] - heights[from] : tops[target];
      listeners.abort();
      cancelAnimationFrame(frame);
      setDrag({ key, from, to: target, settling: true });
      element.style.setProperty('--drag-offset', `${restingTop - tops[from]}px`);
      settleTimer = window.setTimeout(
        () => {
          // One paint swaps transforms for real positions, so nothing jumps.
          flushSync(() => {
            if (target !== from) onReorder(moveItem(keys, from, target));
            setDrag(null);
          });
          element.style.removeProperty('--drag-offset');
          stop();
        },
        prefersReducedMotion() ? 0 : SLIDE_MS,
      );
    };

    window.addEventListener(
      'pointermove',
      (moveEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        clientY = moveEvent.clientY;
        if (!layout && Math.abs(clientY + window.scrollY - startY) < DRAG_THRESHOLD_PX) return;
        if (!layout) lift();
        follow();
      },
      { signal },
    );
    window.addEventListener(
      'pointerup',
      (upEvent) => {
        if (upEvent.pointerId === pointerId) drop(to);
      },
      { signal },
    );
    window.addEventListener(
      'pointercancel',
      (cancelEvent) => {
        if (cancelEvent.pointerId === pointerId) drop(from);
      },
      { signal },
    );
    window.addEventListener(
      'keydown',
      (keyEvent) => {
        if (keyEvent.key === 'Escape') drop(from);
      },
      { signal },
    );
  }

  /** Applies a change made without dragging, sliding sections to their new places. */
  function slide(change: () => void) {
    const before = new Map(
      [...elements.current].map(([key, element]) => [key, element.getBoundingClientRect().top]),
    );
    flushSync(change);
    if (prefersReducedMotion()) return;
    for (const [key, element] of elements.current) {
      const distance = (before.get(key) ?? 0) - element.getBoundingClientRect().top;
      if (!before.has(key) || distance === 0) continue;
      element.animate?.(
        [{ transform: `translateY(${distance}px)` }, { transform: 'translateY(0)' }],
        { duration: SLIDE_MS, easing: SLIDE_EASING },
      );
    }
  }

  function sectionProps(key: string): SectionDragProps {
    const index = keys.indexOf(key);
    let dragState: SectionDragProps['dragState'] = 'idle';
    let aside = 0;
    if (drag?.key === key) {
      dragState = drag.settling ? 'settling' : 'held';
    } else if (drag) {
      dragState = 'aside';
      if (index > drag.from && index <= drag.to) aside = -shift;
      if (index < drag.from && index >= drag.to) aside = shift;
    }
    return {
      ref: (element) => {
        if (element) elements.current.set(key, element);
        else elements.current.delete(key);
      },
      dragState,
      style:
        dragState === 'aside' ? ({ '--aside-offset': `${aside}px` } as CSSProperties) : undefined,
      onPointerDown: (event) => press(event, key),
    };
  }

  return { sectionProps, slide };
}
