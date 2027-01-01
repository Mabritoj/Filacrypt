import type { Printer, ProjectFile } from '../../api/types';
import type { WeightUnit } from '../../utils/units';
import { BedCard, type BedCardProps } from './BedCard';
import { bedKey, type Pictures } from './model/pictures';
import type { BedPlan } from './planBeds';
import type { ReadBeds } from './useReadBeds';
import styles from './ProjectPage.module.css';

export interface BedListProps {
  plans: BedPlan[];
  beds: ReadBeds;
  printers: Printer[];
  weightUnit: WeightUnit;
  pictures: Pictures;
  /** The `bedKey` of the one that the 3D view shows. */
  highlightedKey?: string;
  onHighlight: (fileId: string, bed: number) => void;
  onChoose?: BedCardProps['onChoose'];
  /** Takes the sliced file of a bed, by its number when that's known. Leave out for someone who may only look. */
  onAddSliced?: (files: File[], model: ProjectFile, bed?: number) => void;
  /** Sets how often a bed is printed. Leave out for someone who may only look. */
  onQuantity?: (file: ProjectFile, beds: number[], quantity: number) => void;
  isSaving?: boolean;
}

/** Every bed of a project, with what to have in the printer for it. */
export function BedList({
  plans,
  beds,
  printers,
  weightUnit,
  pictures,
  highlightedKey,
  onHighlight,
  onChoose,
  onAddSliced,
  onQuantity,
  isSaving,
}: BedListProps) {
  const fileOf = ({ fileId }: BedPlan) => beds.files.find(({ id }) => id === fileId)!;
  const isPart = (plan: BedPlan) => fileOf(plan).bedCount > 1;
  const isSeveral = new Set(plans.filter(isPart).map(({ fileId }) => fileId)).size > 1;
  return (
    <div className={styles.rows}>
      {plans.map((plan) => {
        const key = bedKey(plan.fileId, plan.number ?? 0);
        return (
          <BedCard
            key={plan.key}
            plan={plan}
            isOfSeveral={isSeveral && isPart(plan)}
            reading={
              beds.reading.has(plan.fileId)
                ? 'busy'
                : beds.unsaid.has(plan.fileId)
                  ? 'unsaid'
                  : undefined
            }
            printers={printers}
            weightUnit={weightUnit}
            picture={pictures.get(key)}
            isHighlighted={key === highlightedKey}
            onHighlight={() => onHighlight(plan.fileId, plan.number!)}
            isSaving={isSaving}
            onChoose={onChoose}
            onAddSliced={
              onAddSliced && ((chosen) => onAddSliced(chosen, fileOf(plan), plan.number))
            }
            onQuantity={
              onQuantity && ((quantity) => onQuantity(fileOf(plan), plan.numbers, quantity))
            }
          />
        );
      })}
    </div>
  );
}
