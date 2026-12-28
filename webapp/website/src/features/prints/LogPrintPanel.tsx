import { useId, useState, type FormEvent } from 'react';
import { useRecordPrint } from '../../api/prints';
import { usePreferences } from '../../api/user';
import type { PrintOutcome, Printer, Spool } from '../../api/types';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Field } from '../../components/Field';
import { NumberInput } from '../../components/NumberInput';
import { SegmentedControl } from '../../components/SegmentedControl';
import { SidePanel } from '../../components/SidePanel';
import { TextInput } from '../../components/TextInput';
import { createId } from '../../utils/createId';
import { formatWeight } from '../../utils/units';
import { slotLabel } from '../printers/printers';
import styles from './LogPrintPanel.module.css';

const OUTCOMES: { value: PrintOutcome; label: string }[] = [
  { value: 'finished', label: 'Finished' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export interface LogPrintPanelProps {
  workspaceId: string;
  printer: Printer;
  spoolsById: Map<string, Spool>;
  onClose: () => void;
}

/** Records a print by hand: what it was, and how much each loaded spool lost. */
export function LogPrintPanel({ workspaceId, printer, spoolsById, onClose }: LogPrintPanelProps) {
  const { weightUnit } = usePreferences();
  const recordPrint = useRecordPrint(workspaceId);
  const formId = useId();
  /** The same for every try, so one that did arrive isn't counted again. */
  const [printId] = useState(createId);
  const [name, setName] = useState('');
  const [outcome, setOutcome] = useState<PrintOutcome>('finished');
  const [grams, setGrams] = useState<Record<string, string>>({});
  const [nothingUsed, setNothingUsed] = useState(false);
  /** As they were when the form opened: what's loaded can change under it. */
  const [slots] = useState(printer.slots);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const used = slots
      .map(({ slot, spoolId }) => ({ slot, spoolId, grams: Number(grams[spoolId] ?? 0) }))
      .filter((use) => use.grams > 0);
    setNothingUsed(used.length === 0);
    if (used.length === 0) return;
    recordPrint.mutate(
      {
        printId,
        printerId: printer.id,
        name: name.trim(),
        outcome,
        endedAt: new Date().toISOString(),
        used,
      },
      { onSuccess: onClose },
    );
  }

  const pending = recordPrint.isPending;
  return (
    <SidePanel
      title={`Log a print on ${printer.name}`}
      onClose={onClose}
      closeOnEscape={!pending}
      error={nothingUsed ? 'Fill in how much at least one spool used.' : recordPrint.error?.message}
      footer={
        slots.length > 0 && (
          <>
            <Button variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" form={formId} loading={pending}>
              {pending ? 'Saving…' : 'Log print'}
            </Button>
          </>
        )
      }
    >
      {slots.length === 0 ? (
        <EmptyState title="Nothing is loaded">
          Load the spool it used, then log the print.
        </EmptyState>
      ) : (
        <form id={formId} className={styles.form} onSubmit={handleSubmit}>
          <Field label="What was printed">
            <TextInput
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="bracket.stl"
              maxLength={300}
              autoComplete="off"
              // Spaces alone aren't a name.
              pattern=".*\S.*"
              title="Say what was printed"
              required
            />
          </Field>
          <SegmentedControl
            label="How it ended"
            value={outcome}
            onChange={setOutcome}
            options={OUTCOMES}
          />
          {slots.map(({ slot, spoolId }) => {
            const spool = spoolsById.get(spoolId);
            const spoolName = spool?.materialName ?? 'Spool';
            return (
              <Field
                key={slot}
                label={
                  printer.slotCount === 1
                    ? `${spoolName} used`
                    : `${spoolName} used, ${slotLabel(printer, slot)}`
                }
                hint={spool && `${formatWeight(spool.remainingWeightG, weightUnit)} left`}
              >
                <NumberInput
                  value={grams[spoolId] ?? ''}
                  onChange={(event) => {
                    setGrams({ ...grams, [spoolId]: event.target.value });
                    setNothingUsed(false);
                  }}
                  unit="g"
                  min={0}
                  max={25000}
                  step="any"
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>
            );
          })}
        </form>
      )}
    </SidePanel>
  );
}
