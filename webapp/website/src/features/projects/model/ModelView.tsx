import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Button } from '../../../components/Button';
import { IconButton } from '../../../components/IconButton';
import { MinusIcon, PlusIcon } from '../../../components/icons';
import { Text } from '../../../components/Text';
import { cx } from '../../../utils/cx';
import { drawShapes, limited, START, type Drawing, type Look, type Selection } from './drawShapes';
import type { Shapes } from './readShapes';
import styles from './ModelView.module.css';

export interface ModelViewProps {
  shapes: Shapes;
  /** `#rrggbb` by filament. */
  colors: ReadonlyMap<number, string>;
  /** Shows only this of it. */
  selection?: Selection;
  /** Goes back to how it was at the start when this changes. */
  startOver?: string;
  /** Called with the way to take pictures of parts: nothing while there's none, and `null` if there won't be. */
  onReady?: (takePicture: Drawing['takePicture'] | null | undefined) => void;
  /** What it shows, for someone who can't see it. */
  label: string;
  className?: string;
}

/** How far one key press or a click on a button goes. */
const TURN_STEP = Math.PI / 12;
const ZOOM_STEP = 1.3;
/** A drag over this many pixels is one radian. */
const PIXELS_PER_RADIAN = 150;

const KEYS: Record<string, (look: Look) => Partial<Look>> = {
  ArrowLeft: ({ turn }) => ({ turn: turn - TURN_STEP }),
  ArrowRight: ({ turn }) => ({ turn: turn + TURN_STEP }),
  ArrowUp: ({ tilt }) => ({ tilt: tilt - TURN_STEP }),
  ArrowDown: ({ tilt }) => ({ tilt: tilt + TURN_STEP }),
  '+': ({ zoom }) => ({ zoom: zoom * ZOOM_STEP }),
  '=': ({ zoom }) => ({ zoom: zoom * ZOOM_STEP }),
  '-': ({ zoom }) => ({ zoom: zoom / ZOOM_STEP }),
  '0': () => START,
};

/** A model to turn and zoom: drag, two fingers or the wheel, the buttons, or the keyboard. */
export function ModelView({
  shapes,
  colors,
  selection,
  startOver,
  onReady,
  label,
  className,
}: ModelViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef<Drawing | undefined>(undefined);
  const lookRef = useRef(START);
  const frameRef = useRef(0);
  /** Where each finger is. */
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const [isUnable, setIsUnable] = useState(false);

  /** At most one drawing for each picture the screen shows. */
  const change = useCallback((next: (look: Look) => Partial<Look>) => {
    lookRef.current = limited({ ...lookRef.current, ...next(lookRef.current) });
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => drawingRef.current?.draw(lookRef.current));
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const drawing = drawShapes(canvas, shapes);
    drawingRef.current = drawing;
    lookRef.current = START;
    setIsUnable(!drawing);
    if (!drawing) {
      onReady?.(null);
      return;
    }

    drawing.draw(START);
    onReady?.(drawing.takePicture);
    const observer = new ResizeObserver(() => drawing.draw(lookRef.current));
    observer.observe(canvas);
    // React's own listener can't keep the page from scrolling.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      change(({ zoom }) => ({ zoom: zoom * Math.exp(-event.deltaY / 600) }));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(frameRef.current);
      observer.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      onReady?.(undefined);
      drawing.dispose();
      drawingRef.current = undefined;
    };
  }, [shapes, onReady, change]);

  useEffect(() => drawingRef.current?.setColors(colors), [colors, shapes]);
  useEffect(() => drawingRef.current?.setSelection(selection), [selection, shapes]);
  useEffect(() => {
    if (lookRef.current === START) return;
    cancelAnimationFrame(frameRef.current);
    lookRef.current = START;
    drawingRef.current?.draw(START);
  }, [startOver]);

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const pointers = pointersRef.current;
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const now = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, now);
    const [dx, dy] = [now.x - before.x, now.y - before.y];
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    const half = event.currentTarget.clientHeight / 2;

    if (other) {
      const grown =
        Math.hypot(now.x - other.x, now.y - other.y) /
        Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
      // Each finger does half of the moving.
      change(({ zoom, moveX, moveY }) => ({
        zoom: zoom * grown,
        moveX: moveX + dx / half / 2,
        moveY: moveY - dy / half / 2,
      }));
    } else if (event.shiftKey) {
      change(({ moveX, moveY }) => ({ moveX: moveX + dx / half, moveY: moveY - dy / half }));
    } else {
      change(({ turn, tilt }) => ({
        turn: turn - dx / PIXELS_PER_RADIAN,
        tilt: tilt + dy / PIXELS_PER_RADIAN,
      }));
    }
  }

  const release = (event: PointerEvent) => void pointersRef.current.delete(event.pointerId);

  function handleKeyDown(event: KeyboardEvent) {
    const next = KEYS[event.key];
    if (!next || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    change(next);
  }

  if (isUnable) {
    return (
      <div className={cx(styles.frame, className)}>
        <Text tone="muted" as="p" className={styles.unable}>
          This browser can&apos;t show models in 3D.
        </Text>
      </div>
    );
  }

  return (
    <div className={cx(styles.frame, className)}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        role="img"
        aria-label={`${label}. Turn it with the arrow keys, and zoom with plus and minus.`}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={handleKeyDown}
      />
      <div className={styles.controls}>
        <IconButton
          label="Zoom in"
          variant="outline"
          size="lg"
          icon={<PlusIcon size={18} />}
          onClick={() => change(KEYS['+'])}
        />
        <IconButton
          label="Zoom out"
          variant="outline"
          size="lg"
          icon={<MinusIcon size={18} />}
          onClick={() => change(KEYS['-'])}
        />
        <Button variant="secondary" onClick={() => change(KEYS['0'])}>
          Reset view
        </Button>
      </div>
    </div>
  );
}
