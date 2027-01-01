import { useState } from 'react';
import { useAssignSpool } from '../../api/prints';
import { usePrinters } from '../../api/printers';
import { useSpools } from '../../api/spools';
import { usePreferences } from '../../api/user';
import type { PrintPlace, Spool } from '../../api/types';
import { ErrorMessage } from '../../components/ErrorMessage';
import { LoadingSpool } from '../../components/LoadingSpool';
import { Field } from '../../components/Field';
import { NumberInput } from '../../components/NumberInput';
import { SidePanel } from '../../components/SidePanel';
import { Text } from '../../components/Text';
import { formatUsedWeight } from '../../utils/units';
import { retryFailed } from '../../utils/retryFailed';
import { SpoolPicker } from '../printers/SpoolPicker';
import { groupByPlace, useSpoolChoices } from '../printers/useSpoolChoices';
import { printPlaceLabel } from './printText';
import styles from './ChooseSpoolPanel.module.css';

export interface ChooseSpoolPanelProps {
  workspaceId: string;
  print: PrintPlace & { printId: string; printerId: string; name: string; usedWeightG: number };
  /** The spool it is on now. Leave out for a print that needs one. */
  from?: Spool;
  onClose: () => void;
}

/** Chooses which spool a print used: one tap on a spool saves it and closes the panel. */
export function ChooseSpoolPanel({ workspaceId, print, from, onClose }: ChooseSpoolPanelProps) {
  const { weightUnit } = usePreferences();
  const spoolsQuery = useSpools(workspaceId);
  const printersQuery = usePrinters(workspaceId);
  const { data: spools } = spoolsQuery;
  const { data: printers } = printersQuery;
  const assignSpool = useAssignSpool(workspaceId);
  const [gramsToMove, setGramsToMove] = useState(String(print.usedWeightG));

  const inSlotNow = printers
    ?.find(({ id }) => id === print.printerId)
    ?.slots.find(({ slot }) => slot === print.slot)?.spoolId;
  const place = printPlaceLabel(print);
  const choices = useSpoolChoices({
    spools: spools ?? [],
    printers: printers ?? [],
    group: groupByPlace(`In ${place} now`, inSlotNow ? [inSlotNow] : []),
    exceptId: from?.id,
    withEmpty: true,
  });

  const grams = Number(gramsToMove);
  const amountError =
    from && !(gramsToMove.trim() !== '' && grams > 0 && grams <= print.usedWeightG)
      ? `Fill in more than 0 and at most ${print.usedWeightG} g.`
      : undefined;

  function choose(spoolId: string) {
    if (amountError) return;
    const { printId, slot, usedWeightG } = print;
    const keepWeightG = Math.round((usedWeightG - grams) * 100) / 100;
    assignSpool.mutate(
      {
        printId,
        slot,
        spoolId,
        ...(from && { fromSpoolId: from.id }),
        ...(from && keepWeightG > 0 && { keepWeightG }),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <SidePanel
      title={from ? 'Move to another spool' : 'Choose spool'}
      onClose={onClose}
      closeOnEscape={!assignSpool.isPending}
      closeOnBackdropClick={!assignSpool.isPending}
      error={assignSpool.error?.message}
    >
      <div className={styles.body}>
        <div>
          <Text as="p" className={styles.name}>
            {print.name}
          </Text>
          <Text variant="meta" as="p">
            {place} · {formatUsedWeight(print.usedWeightG, weightUnit)}
          </Text>
        </div>
        {from && (
          <Field
            label="How much to move"
            hint={`${from.materialName} gets it back. Move less if the spool was changed halfway.`}
            error={amountError}
          >
            <NumberInput
              value={gramsToMove}
              onChange={(event) => setGramsToMove(event.target.value)}
              unit="g"
              min={0}
              max={print.usedWeightG}
              step="any"
              inputMode="decimal"
              disabled={assignSpool.isPending}
            />
          </Field>
        )}
        {spoolsQuery.isLoadingError || printersQuery.isLoadingError ? (
          <ErrorMessage
            message="Your spools didn't load."
            onRetry={() => retryFailed([spoolsQuery, printersQuery])}
          />
        ) : !spools || !printers ? (
          <LoadingSpool message="Loading spools…" size="sm" />
        ) : (
          <SpoolPicker
            choices={choices}
            weightUnit={weightUnit}
            canAddSpool={false}
            pendingId={assignSpool.isPending ? assignSpool.variables.spoolId : undefined}
            pendingLabel="Saving…"
            onSelect={({ spool }) => choose(spool.id)}
          />
        )}
      </div>
    </SidePanel>
  );
}
