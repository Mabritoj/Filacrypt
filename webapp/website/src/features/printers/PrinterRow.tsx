import { useId, type CSSProperties } from 'react';
import type { Printer, Spool } from '../../api/types';
import { Card } from '../../components/Card';
import { IconButton } from '../../components/IconButton';
import { MoreIcon } from '../../components/icons';
import { Menu, MenuGroup, MenuItem } from '../../components/Menu';
import { Text } from '../../components/Text';
import { cx } from '../../utils/cx';
import { formatDay } from '../../utils/format';
import type { WeightUnit } from '../../utils/units';
import { SlotTile } from './SlotTile';
import styles from './PrinterRow.module.css';

export interface PrinterRowProps {
  printer: Printer;
  spoolsById: Map<string, Spool>;
  lowStockThresholdG: number;
  weightUnit: WeightUnit;
  /** Leave out for someone who can't change what is loaded. */
  onSelectSlot?: (slot: number) => void;
  /** Leave out for someone who can't change weights. */
  onLogPrint?: () => void;
  /** Leave both out for someone who can't manage printers. */
  onEdit?: () => void;
  onRemove?: () => void;
}

/** "3 of 5 slots loaded", or since when for a printer with only one. */
function summary({ slotCount, slotWord, slots }: Printer): string {
  if (slotCount > 1) return `${slots.length} of ${slotCount} ${slotWord}s loaded`;
  if (slots.length === 0) return 'Empty';
  return `Loaded ${formatDay(slots[0].loadedAt).replace('Today', 'today')}`;
}

/** One printer: its name, and every slot it has with what is in it. */
export function PrinterRow({
  printer,
  spoolsById,
  lowStockThresholdG,
  weightUnit,
  onSelectSlot,
  onLogPrint,
  onEdit,
  onRemove,
}: PrinterRowProps) {
  const headingId = useId();
  const { slotCount } = printer;
  // Two even lines on a tablet, rather than a long one and a short one.
  const tabletColumns = slotCount <= 5 ? slotCount : Math.min(4, Math.ceil(slotCount / 2));

  return (
    <Card
      as="section"
      padding="none"
      aria-labelledby={headingId}
      className={cx(styles.printer, slotCount === 1 && styles.single)}
    >
      <div className={styles.head}>
        <div className={styles.title}>
          <Text variant="h2" id={headingId} className={styles.name}>
            {printer.name}
          </Text>
          <Text variant="meta" as="p">
            {summary(printer)}
          </Text>
        </div>
        {(onLogPrint || onEdit || onRemove) && (
          <Menu
            label={`${printer.name} options`}
            trigger={(triggerProps) => (
              <IconButton
                {...triggerProps}
                label={`${printer.name} options`}
                icon={<MoreIcon size={18} />}
              />
            )}
          >
            {onLogPrint && (
              <MenuGroup>
                <MenuItem onClick={onLogPrint}>Log a print</MenuItem>
              </MenuGroup>
            )}
            {(onEdit || onRemove) && (
              <MenuGroup>
                <MenuItem onClick={onEdit}>Edit printer</MenuItem>
                <MenuItem tone="destructive" onClick={onRemove}>
                  Remove printer
                </MenuItem>
              </MenuGroup>
            )}
          </Menu>
        )}
      </div>
      <ul className={styles.slots} style={{ '--tablet-columns': tabletColumns } as CSSProperties}>
        {Array.from({ length: slotCount }, (_, index) => {
          const slot = index + 1;
          const loaded = printer.slots.find((item) => item.slot === slot);
          return (
            <li key={slot}>
              <SlotTile
                printer={printer}
                slot={slot}
                loaded={loaded}
                spool={loaded && spoolsById.get(loaded.spoolId)}
                lowStockThresholdG={lowStockThresholdG}
                weightUnit={weightUnit}
                onSelect={onSelectSlot && (() => onSelectSlot(slot))}
              />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
