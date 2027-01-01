import type { Printer, ProjectFile } from '../../api/types';
import type { WeightUnit } from '../../utils/units';
import type { AllocatedNeed } from './allocate';
import { BedCard } from './BedCard';
import { bedKey, type Pictures } from './model/pictures';
import { planBeds } from './planBeds';
import { useReadBeds } from './useReadBeds';
import styles from './ProjectPage.module.css';

export interface BedListProps {
  workspaceId: string;
  files: ProjectFile[];
  needs: AllocatedNeed[];
  printers: Printer[];
  weightUnit: WeightUnit;
  pictures: Pictures;
  /** The `bedKey` of the one that the 3D view shows. */
  highlightedKey?: string;
  onHighlight: (fileId: string, bed: number) => void;
  /** Opens the spools to choose from for a filament. Leave out for someone who may only look. */
  onChoose?: (key: string) => void;
  /** Takes the sliced file of a bed, by its number when that's known. Leave out for someone who may only look. */
  onAddSliced?: (files: File[], model: ProjectFile, bed?: number) => void;
  isSaving?: boolean;
}

/** Every bed of a project, with what to have in the printer for it. */
export function BedList({
  workspaceId,
  files,
  needs,
  printers,
  weightUnit,
  pictures,
  highlightedKey,
  onHighlight,
  onChoose,
  onAddSliced,
  isSaving,
}: BedListProps) {
  const beds = useReadBeds(workspaceId, files, onChoose !== undefined);
  return (
    <div className={styles.rows}>
      {planBeds(beds.files, needs).map((plan) => {
        const key = bedKey(plan.fileId, plan.number ?? 0);
        return (
          <BedCard
            key={plan.key}
            plan={plan}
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
              onAddSliced &&
              ((chosen) =>
                onAddSliced(
                  chosen,
                  beds.files.find(({ id }) => id === plan.fileId)!,
                  plan.number,
                ))
            }
          />
        );
      })}
    </div>
  );
}
