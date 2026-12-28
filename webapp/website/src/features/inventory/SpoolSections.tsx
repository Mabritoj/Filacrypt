import { useState } from 'react';
import type { MaterialType } from '../../api/types';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { TemperatureUnit, WeightUnit } from '../../utils/units';
import type { MaterialSection } from './materialSections';
import { SpoolSection } from './SpoolSection';
import { moveItem, useSectionDrag } from './useSectionDrag';

export interface SpoolSectionsProps {
  sections: MaterialSection[];
  /** Printer names by ID, for the spools that are in one. */
  printerNames: Map<string, string>;
  lowStockThresholdG: number;
  weightUnit: WeightUnit;
  temperatureUnit: TemperatureUnit;
  /** Off while search or filters are hiding sections. */
  canReorder: boolean;
  /** Receives the materials of the sections shown here, in their new order. */
  onReorder: (materials: MaterialType[]) => void;
  /** Present when there is a custom order to undo. */
  onUseAutomaticOrder?: () => void;
}

/** The inventory's sections, which can be dragged into a different order. */
export function SpoolSections({
  sections,
  printerNames,
  lowStockThresholdG,
  weightUnit,
  temperatureUnit,
  canReorder,
  onReorder,
  onUseAutomaticOrder,
}: SpoolSectionsProps) {
  const [announcement, setAnnouncement] = useState('');
  // "Other materials" always comes last, so it isn't part of the order.
  const materials = sections.flatMap(({ key }) => (key === 'other' ? [] : [key]));

  function reorder(next: string[]) {
    const order = next as MaterialType[];
    const moved = order.find((material, index) => material !== materials[index]);
    onReorder(order);
    if (moved) setAnnouncement(`Sections are now in this order: ${order.join(', ')}`);
  }

  const { sectionProps, slide } = useSectionDrag({ keys: materials, onReorder: reorder });
  const move = (from: number, to: number) => slide(() => reorder(moveItem(materials, from, to)));

  return (
    <div>
      {sections.map((section, index) => (
        <SpoolSection
          key={section.key}
          section={section}
          printerNames={printerNames}
          lowStockThresholdG={lowStockThresholdG}
          weightUnit={weightUnit}
          temperatureUnit={temperatureUnit}
          reorder={
            canReorder && materials.length > 1 && section.key !== 'other'
              ? {
                  drag: sectionProps(section.key),
                  onMoveUp: index > 0 ? () => move(index, index - 1) : undefined,
                  onMoveDown:
                    index < materials.length - 1 ? () => move(index, index + 1) : undefined,
                  onUseAutomaticOrder: onUseAutomaticOrder && (() => slide(onUseAutomaticOrder)),
                }
              : undefined
          }
        />
      ))}
      <VisuallyHidden aria-live="polite">{announcement}</VisuallyHidden>
    </div>
  );
}
