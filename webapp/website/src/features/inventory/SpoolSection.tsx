import { useId } from 'react';
import { IconButton } from '../../components/IconButton';
import { GripIcon } from '../../components/icons';
import { Menu, MenuGroup, MenuItem } from '../../components/Menu';
import { Text } from '../../components/Text';
import { cx } from '../../utils/cx';
import { formatWeight, type TemperatureUnit, type WeightUnit } from '../../utils/units';
import type { MaterialSection } from './materialSections';
import { SpoolCard } from './SpoolCard';
import styles from './SpoolSection.module.css';
import type { SectionDragProps } from './useSectionDrag';

/** What makes a section movable. Leave it off for one with a fixed place. */
export interface SectionReorder {
  drag: SectionDragProps;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onUseAutomaticOrder?: () => void;
}

export interface SpoolSectionProps {
  section: MaterialSection;
  /** Printer names by ID, for the spools that are in one. */
  printerNames: Map<string, string>;
  lowStockThresholdG: number;
  weightUnit: WeightUnit;
  temperatureUnit: TemperatureUnit;
  reorder?: SectionReorder;
}

/**
 * One material's spools under a heading with its count and total weight. The
 * heading is also the handle: drag it to move the section, or click its grip
 * for the same moves in a menu.
 */
export function SpoolSection({
  section,
  printerNames,
  lowStockThresholdG,
  weightUnit,
  temperatureUnit,
  reorder,
}: SpoolSectionProps) {
  const headingId = useId();
  const drag = reorder?.drag;

  return (
    <section
      ref={drag?.ref}
      className={cx(styles.section, drag && styles[drag.dragState])}
      style={drag?.style}
      aria-labelledby={headingId}
    >
      <div className={styles.heading}>
        <div
          className={cx(styles.handle, reorder && styles.movable)}
          onPointerDown={drag?.onPointerDown}
        >
          {reorder && (
            <Menu
              label={`Move ${section.title}`}
              align="start"
              trigger={(triggerProps) => (
                <IconButton
                  {...triggerProps}
                  label={`Move ${section.title} section`}
                  size="sm"
                  icon={<GripIcon size={18} />}
                  className={styles.grip}
                />
              )}
            >
              <MenuGroup>
                {reorder.onMoveUp && <MenuItem onClick={reorder.onMoveUp}>Move up</MenuItem>}
                {reorder.onMoveDown && <MenuItem onClick={reorder.onMoveDown}>Move down</MenuItem>}
                {reorder.onUseAutomaticOrder && (
                  <MenuItem onClick={reorder.onUseAutomaticOrder}>Use automatic order</MenuItem>
                )}
              </MenuGroup>
            </Menu>
          )}
          <Text variant="h2" id={headingId}>
            {section.title}
          </Text>
          <Text variant="bodySm" tone="muted" as="span">
            {section.count} {section.count === 1 ? 'spool' : 'spools'},{' '}
            {formatWeight(section.remainingWeightG, weightUnit)}
          </Text>
        </div>
      </div>
      <div className={styles.grid}>
        {section.spools.map((spool) => (
          <SpoolCard
            key={spool.id}
            spool={spool}
            lowStockThresholdG={lowStockThresholdG}
            weightUnit={weightUnit}
            temperatureUnit={temperatureUnit}
            showMaterial={section.key === 'other'}
            printerName={printerNames.get(spool.loadedInPrinterId ?? '')}
          />
        ))}
      </div>
    </section>
  );
}
