import { useChangeFilament } from '../../api/projects';
import type { Printer, Spool } from '../../api/types';
import { SidePanel } from '../../components/SidePanel';
import { Text } from '../../components/Text';
import { formatWeight, type WeightUnit } from '../../utils/units';
import { SpoolPicker } from '../printers/SpoolPicker';
import { pick, useSpoolChoices } from '../printers/useSpoolChoices';
import { allocate, type AllocatedNeed } from './allocate';
import { filamentName } from './needs';
import { listNames, partsText } from './projectText';
import { suggestSpools } from './suggest';
import styles from './SpoolsPanel.module.css';

export interface SpoolsPanelProps {
  workspaceId: string;
  projectId: string;
  need: AllocatedNeed;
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
  needs,
  spools,
  printers,
  weightUnit,
  canAddSpool,
  onClose,
}: SpoolsPanelProps) {
  const changeFilament = useChangeFilament(workspaceId, projectId);
  const { close, sameMaterial, others } = suggestSpools(need, needs, spools);
  const ids = (list: Spool[]) => list.map(({ id }) => id);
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
    const spoolIds = [...ids(need.uses.map((use) => use.spool)), spool.id];
    const after = allocate(
      needs.map((other) => (other.key === need.key ? { ...other, spoolIds } : other)),
      spools,
    ).find(({ key }) => key === need.key);
    changeFilament.mutate(
      { colorHex: need.colorHex ?? null, materialType: need.materialType ?? null, spoolIds },
      { onSuccess: () => after?.status !== 'short' && onClose() },
    );
  }

  const chosen = listNames(need.uses.map(({ spool }) => spool.materialName));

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
          {need.missingG > 0 && need.uses.length > 0
            ? `${chosen} chosen, ${formatWeight(need.missingG, weightUnit)} to go.`
            : need.grams > 0
              ? `Needs ${formatWeight(need.grams, weightUnit)}${chosen && `. ${chosen} chosen`}.`
              : `Used for: ${partsText(need.parts)}.`}
        </Text>
        <SpoolPicker
          choices={choices}
          weightUnit={weightUnit}
          canAddSpool={canAddSpool}
          pendingId={
            changeFilament.isPending ? changeFilament.variables.spoolIds?.at(-1) : undefined
          }
          pendingLabel="Saving…"
          onSelect={({ spool }) => add(spool)}
        />
      </div>
    </SidePanel>
  );
}
