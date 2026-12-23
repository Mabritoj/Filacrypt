import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { MaterialType } from '../../api/types';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorMessage } from '../../components/ErrorMessage';
import { IconButton } from '../../components/IconButton';
import { ChevronDownIcon, ChevronUpIcon, GripIcon } from '../../components/icons';
import { Text } from '../../components/Text';
import { cx } from '../../utils/cx';
import { toMaterialOrder, type MaterialSummary } from './materialSections';
import styles from './MaterialOrderEditor.module.css';

export interface MaterialOrderEditorProps {
  /** Every material on the shelf, in its current order. */
  materials: MaterialSummary[];
  savedOrder: MaterialType[];
  isSaving: boolean;
  hasError: boolean;
  /** An empty order hands the arranging back to the app. */
  onSave: (materialOrder: MaterialType[]) => void;
  onCancel: () => void;
}

interface Drag {
  materialType: MaterialType;
  pointerId: number;
  startY: number;
  startIndex: number;
  startOrder: MaterialSummary[];
  /** Distance from one row to the next. */
  rowStep: number;
  /** How far the held row sits from its slot, in px. */
  offsetY: number;
}

function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * Arranges the inventory's material sections: drag a row by its handle, or use
 * its up and down buttons. Nothing is saved until Done.
 */
export function MaterialOrderEditor({
  materials,
  savedOrder,
  isSaving,
  hasError,
  onSave,
  onCancel,
}: MaterialOrderEditorProps) {
  const [arranged, setArranged] = useState(materials);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  const refocus = useRef<HTMLElement | null>(null);

  // Reordering the DOM blurs a button that moved with its row.
  useEffect(() => {
    refocus.current?.focus();
    refocus.current = null;
  }, [arranged]);

  function announce(materialType: MaterialType, index: number) {
    setAnnouncement(`${materialType} is now ${index + 1} of ${arranged.length}`);
  }

  function step(index: number, by: -1 | 1, button: HTMLElement) {
    const target = index + by;
    if (target < 0 || target >= arranged.length) return;
    refocus.current = button;
    setArranged(move(arranged, index, target));
    announce(arranged[index].materialType, target);
  }

  function startDrag(event: ReactPointerEvent<HTMLElement>, index: number) {
    if (event.button !== 0 || drag) return;
    const rows = listRef.current?.children;
    if (!rows || rows.length < 2) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      materialType: arranged[index].materialType,
      pointerId: event.pointerId,
      startY: event.clientY,
      startIndex: index,
      startOrder: arranged,
      rowStep: rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top,
      offsetY: 0,
    });
  }

  function moveDrag(event: ReactPointerEvent<HTMLElement>) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const last = drag.startOrder.length - 1;
    const distance = Math.min(
      Math.max(event.clientY - drag.startY, -drag.startIndex * drag.rowStep),
      (last - drag.startIndex) * drag.rowStep,
    );
    const shift = drag.rowStep > 0 ? Math.round(distance / drag.rowStep) : 0;
    setArranged(move(drag.startOrder, drag.startIndex, drag.startIndex + shift));
    setDrag({ ...drag, offsetY: distance - shift * drag.rowStep });
  }

  function endDrag(event: ReactPointerEvent<HTMLElement>) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    announce(
      drag.materialType,
      arranged.findIndex(({ materialType }) => materialType === drag.materialType),
    );
    setDrag(null);
  }

  function cancelDrag(event: ReactPointerEvent<HTMLElement>) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    setArranged(drag.startOrder);
    setDrag(null);
  }

  function finish() {
    const unchanged = arranged.every((material, index) => material === materials[index]);
    if (unchanged) onCancel();
    else onSave(toMaterialOrder(arranged, savedOrder));
  }

  return (
    <Card className={styles.editor}>
      <Text variant="h2">Reorder sections</Text>
      <Text variant="bodySm" tone="muted" className={styles.hint}>
        Drag a material to where you want it. One with a single spool gets its own section if you
        move it up.
      </Text>

      <ol className={styles.list} ref={listRef}>
        {arranged.map(({ materialType, count }, index) => {
          const held = drag?.materialType === materialType;
          return (
            <li
              key={materialType}
              className={cx(styles.row, held && styles.held)}
              style={held ? ({ '--offset': `${drag.offsetY}px` } as CSSProperties) : undefined}
            >
              {/* Pointer-only: the buttons at the end of the row do the same job. */}
              <span
                className={styles.handle}
                aria-hidden="true"
                data-testid={`drag-${materialType}`}
                onPointerDown={(event) => startDrag(event, index)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={cancelDrag}
              >
                <GripIcon size={20} />
              </span>
              <span className={styles.name}>{materialType}</span>
              <Text variant="bodySm" tone="muted" as="span" className={styles.count}>
                {count} {count === 1 ? 'spool' : 'spools'}
              </Text>
              <IconButton
                label={`Move ${materialType} up`}
                icon={<ChevronUpIcon size={18} />}
                aria-disabled={index === 0}
                onClick={(event) => step(index, -1, event.currentTarget)}
              />
              <IconButton
                label={`Move ${materialType} down`}
                icon={<ChevronDownIcon size={18} />}
                aria-disabled={index === arranged.length - 1}
                onClick={(event) => step(index, 1, event.currentTarget)}
              />
            </li>
          );
        })}
      </ol>
      <div className={styles.announcement} aria-live="polite">
        {announcement}
      </div>

      {hasError && <ErrorMessage message="Couldn't save the order. Try again." />}

      <div className={styles.actions}>
        {savedOrder.length > 0 && (
          <Button
            variant="ghost"
            className={styles.reset}
            disabled={isSaving}
            onClick={() => onSave([])}
          >
            Use automatic order
          </Button>
        )}
        <Button variant="secondary" onClick={onCancel} disabled={isSaving}>
          Cancel
        </Button>
        <Button loading={isSaving} onClick={finish}>
          Done
        </Button>
      </div>
    </Card>
  );
}
