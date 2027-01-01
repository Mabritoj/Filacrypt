import { useChangeFilament } from '../../api/projects';
import type { Printer, Spool } from '../../api/types';
import { SidePanel } from '../../components/SidePanel';
import { Text } from '../../components/Text';
import { formatWeight, type WeightUnit } from '../../utils/units';
import { SpoolPicker } from '../printers/SpoolPicker';
import { pick, useSpoolChoices } from '../printers/useSpoolChoices';
import { allocate, type AllocatedNeed } from './allocate';
import { filamentName, identityOf } from './needs';
import { listNames, partsText } from './projectText';
import { suggestSpools } from './suggest';
import styles from './SpoolsPanel.module.css';

export interface SpoolsPanelProps {
  workspaceId: string;
  projectId: string;
  need: AllocatedNeed;
  /** The chosen ones that the next pick takes the place of. Without any, it's one more. */
  instead?: string[];
  needs: AllocatedNeed[];
  spools: Spool[];
  printers: Printer[];
  weightUnit: WeightUnit;
  canAddSpool: boolean;
  onClose: () => void;
}

/**
 * Chooses the spools for a filament. One tap adds one; the panel stays open
 * until they are enough, and closes right away when the grams aren't known.
 */
export function SpoolsPanel({
  workspaceId,
  projectId,
  need,
  instead = [],
  needs,
  spools,
  printers,
  weightUnit,
  canAddSpool,
  onClose,
}: SpoolsPanelProps) {
  const changeFilament = useChangeFilament(workspaceId, projectId);
  const ids = (list: Spool[]) => list.map(({ id }) => id);
  /** What the project comes to with these spools for this filament. */
  const withSpools = (spoolIds: string[]) =>
    allocate(
      needs.map((other) => (other.key === need.key ? { ...other, spoolIds } : other)),
      spools,
    );
  const keyed = (list: AllocatedNeed[]) => list.find(({ key }) => key === need.key)!;

  const chosenIds = ids(need.uses.map(({ spool }) => spool));
  // Once one was picked they are gone, and the next pick is one more.
  const leaving = chosenIds.filter((id) => instead.includes(id));
  const staying = chosenIds.filter((id) => !leaving.includes(id));
  const before = leaving.length > 0 ? withSpools(staying) : needs;
  const { close, sameMaterial, others } = suggestSpools(
    keyed(before),
    before,
    spools.filter(({ id }) => !leaving.includes(id)),
  );
  const choices = useSpoolChoices({
    spools: [...close, ...sameMaterial, ...others],
    printers,
    group: (matching) => [
      { title: 'Close matches', choices: pick(matching, ids(close)) },
      { title: 'Same material', choices: pick(matching, ids(sameMaterial)) },
      {
        title: need.materialType ? 'Other materials' : 'Other spools',
        choices: pick(matching, ids(others)),
      },
    ],
  });

  function add(spool: Spool) {
    const spoolIds = [...staying, spool.id];
    const { status } = keyed(withSpools(spoolIds));
    changeFilament.mutate([{ ...identityOf(need), spoolIds }], {
      onSuccess: () => status !== 'short' && onClose(),
    });
  }

  const namesOf = (spoolIds: string[]) =>
    listNames(
      need.uses.flatMap(({ spool }) => (spoolIds.includes(spool.id) ? spool.materialName : [])),
    );
  const chosen = namesOf(chosenIds);
  const needed = `Needs ${formatWeight(need.grams, weightUnit)}`;

  return (
    <SidePanel
      title={filamentName(need)}
      onClose={onClose}
      closeOnEscape={!changeFilament.isPending}
      closeOnBackdropClick={!changeFilament.isPending}
      error={changeFilament.error?.message}
    >
      <div className={styles.body}>
        <Text tone="muted" role="status">
          {leaving.length > 0
            ? `Pick one to use instead of ${namesOf(leaving)}, on every bed with this filament.${need.grams > 0 ? ` ${needed}.` : ''}`
            : need.missingG > 0 && need.uses.length > 0
              ? `${chosen} chosen, ${formatWeight(need.missingG, weightUnit)} to go.`
              : need.grams > 0
                ? `${needed}${chosen && `. ${chosen} chosen`}.`
                : `Used for: ${partsText(need.parts)}.`}
        </Text>
        <SpoolPicker
          choices={choices}
          weightUnit={weightUnit}
          canAddSpool={canAddSpool}
          pendingId={
            changeFilament.isPending ? changeFilament.variables[0].spoolIds?.at(-1) : undefined
          }
          pendingLabel="Saving…"
          onSelect={({ spool }) => add(spool)}
        />
      </div>
    </SidePanel>
  );
}
