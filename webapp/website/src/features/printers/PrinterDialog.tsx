import { useId, useState, type FormEvent } from 'react';
import { useSavePrinter } from '../../api/printers';
import type { Printer } from '../../api/types';
import { Button } from '../../components/Button';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { NumberInput } from '../../components/NumberInput';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Text } from '../../components/Text';
import { TextInput } from '../../components/TextInput';
import { LIMITS } from '../../utils/limits';
import styles from './PrinterDialog.module.css';

/** One nozzle, an AMS, an MMU, a tool changer. Anything else is typed in. */
const COMMON_SLOT_COUNTS = ['1', '4', '5', '8'];
const OTHER = 'other';
const SLOT_COUNT_OPTIONS = [
  ...COMMON_SLOT_COUNTS.map((count) => ({ value: count, label: count })),
  { value: OTHER, label: 'Other' },
];

export interface PrinterDialogProps {
  workspaceId: string;
  /** The printer to change; leave out to add one. */
  printer?: Printer;
  onClose: () => void;
}

/** What Filacrypt needs to know about a printer: its name, and how many spools it holds. */
export function PrinterDialog({ workspaceId, printer, onClose }: PrinterDialogProps) {
  const savePrinter = useSavePrinter(workspaceId);
  const formId = useId();
  const [name, setName] = useState(printer?.name ?? '');
  const savedCount = String(printer?.slotCount ?? 1);
  const isCommon = COMMON_SLOT_COUNTS.includes(savedCount);
  const [slotChoice, setSlotChoice] = useState(isCommon ? savedCount : OTHER);
  const [otherCount, setOtherCount] = useState(isCommon ? '' : savedCount);
  const [slotWord, setSlotWord] = useState(printer?.slotWord ?? 'slot');

  const slotCount = Number(slotChoice === OTHER ? otherCount : slotChoice);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    savePrinter.mutate(
      { id: printer?.id, name: name.trim(), slotCount, slotWord },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal
      title={printer ? 'Edit printer' : 'Add printer'}
      size="md"
      onCancel={onClose}
      closeOnEscape={!savePrinter.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={savePrinter.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={savePrinter.isPending}>
            {savePrinter.isPending ? 'Saving…' : printer ? 'Save changes' : 'Add printer'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit}>
        <Field label="Name">
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="MK4S"
            maxLength={LIMITS.name}
            autoComplete="off"
            // Spaces alone aren't a name.
            pattern=".*\S.*"
            title="Give the printer a name"
            required
          />
        </Field>
        <div className={styles.choice}>
          <SegmentedControl
            label="Spools it holds at once"
            value={slotChoice}
            onChange={setSlotChoice}
            options={SLOT_COUNT_OPTIONS}
          />
          <Text variant="meta" as="p">
            Count each tool, or each slot of an MMU or AMS.
          </Text>
        </div>
        {slotChoice === OTHER && (
          <Field label="How many" hint={`From 1 to ${LIMITS.slots}.`}>
            <NumberInput
              value={otherCount}
              onChange={(event) => setOtherCount(event.target.value)}
              min={1}
              max={LIMITS.slots}
              step={1}
              inputMode="numeric"
              required
            />
          </Field>
        )}
        {/* A printer that holds one is only called by its name. */}
        {slotCount > 1 && (
          <div className={styles.choice}>
            <SegmentedControl
              label="Call each one a"
              value={slotWord}
              onChange={setSlotWord}
              options={[
                { value: 'slot', label: 'Slot' },
                { value: 'tool', label: 'Tool' },
              ]}
            />
            <Text variant="meta" as="p">
              Filacrypt will say “{name.trim() || 'MK4S'}, {slotWord} 2”.
            </Text>
          </div>
        )}
        {savePrinter.isError && <ErrorMessage message={savePrinter.error.message} />}
      </form>
    </Modal>
  );
}
