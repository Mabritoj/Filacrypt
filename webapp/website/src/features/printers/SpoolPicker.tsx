import { useId } from 'react';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { EmptyState } from '../../components/EmptyState';
import { SearchInput } from '../../components/SearchInput';
import { Text } from '../../components/Text';
import type { WeightUnit } from '../../utils/units';
import { SpoolOption } from './SpoolOption';
import type { SpoolChoice, SpoolChoices, SpoolGroup } from './useSpoolChoices';
import styles from './SpoolPicker.module.css';

export interface SpoolPickerProps {
  choices: SpoolChoices;
  weightUnit: WeightUnit;
  /** Whether to offer adding one when there is nothing to choose. */
  canAddSpool: boolean;
  /** The spool being saved. The list waits for it. */
  pendingId?: string;
  /** What to say on that one, e.g. "Loading…". */
  pendingLabel: string;
  onSelect: (choice: SpoolChoice) => void;
}

/** A searchable list of spools, where one tap chooses. */
export function SpoolPicker({
  choices,
  weightUnit,
  canAddSpool,
  pendingId,
  pendingLabel,
  onSelect,
}: SpoolPickerProps) {
  const { groups, search, setSearch, materials, toggleMaterial, availableMaterials } = choices;

  if (!choices.hasChoices) {
    return (
      <EmptyState
        title="No other spools"
        action={canAddSpool && <Button to="/scan">Add spool</Button>}
      >
        Spools with filament left on them show up here.
      </EmptyState>
    );
  }

  return (
    <div className={styles.picker}>
      <SearchInput label="Search spools" value={search} onValueChange={setSearch} />
      {availableMaterials.length > 1 && (
        <div className={styles.materials} role="group" aria-label="Materials">
          {availableMaterials.map((material) => (
            <Chip
              key={material}
              pressed={materials.includes(material)}
              onClick={() => toggleMaterial(material)}
            >
              {material}
            </Chip>
          ))}
        </div>
      )}
      {groups.length === 0 && (
        <Text tone="muted" className={styles.none}>
          No spools match your search.
        </Text>
      )}
      {groups.map((group) => (
        <Group key={group.title} group={group}>
          {group.choices.map((choice) => {
            const { spool, where, hasLookalike } = choice;
            return (
              <li key={spool.id}>
                <SpoolOption
                  spool={spool}
                  where={where}
                  hasLookalike={hasLookalike}
                  weightUnit={weightUnit}
                  pendingLabel={pendingId === spool.id ? pendingLabel : undefined}
                  disabled={pendingId !== undefined}
                  onSelect={() => onSelect(choice)}
                />
              </li>
            );
          })}
        </Group>
      ))}
    </div>
  );
}

function Group({ group, children }: { group: SpoolGroup; children: React.ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <Text variant="label" as="h3" id={headingId} className={styles.heading}>
        {group.title}
      </Text>
      <ul className={styles.options}>{children}</ul>
    </section>
  );
}
