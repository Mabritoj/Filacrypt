import { useId, useState, type FormEvent } from 'react';
import { useSavePrinter } from '../../api/printers';
import type { Printer } from '../../api/types';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { NumberInput } from '../../components/NumberInput';
import { SegmentedControl } from '../../components/SegmentedControl';
import { TextInput } from '../../components/TextInput';
import styles from './PrinterDialog.module.css';

const MAX_SLOTS = 16;
/** One nozzle, an MMU or AMS-style unit, a tool changer. */
const COMMON_SLOT_COUNTS = [1, 5, 8];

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
  const [slotCount, setSlotCount] = useState(String(printer?.slotCount ?? 1));
  const [slotWord, setSlotWord] = useState(printer?.slotWord ?? 'slot');

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    savePrinter.mutate(
      { id: printer?.id, name: name.trim(), slotCount: Number(slotCount), slotWord },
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
            maxLength={80}
            autoComplete="off"
            // Spaces alone aren't a name.
            pattern=".*\S.*"
            title="Give the printer a name"
            required
          />
        </Field>
        <Field label="Spools it holds at once" hint="Count each tool or MMU slot.">
          <NumberInput
            value={slotCount}
            onChange={(event) => setSlotCount(event.target.value)}
            min={1}
            max={MAX_SLOTS}
            step={1}
            inputMode="numeric"
            required
          />
        </Field>
        <div className={styles.quick} role="group" aria-label="Common numbers of spools">
          {COMMON_SLOT_COUNTS.map((count) => (
            <Chip
              key={count}
              pressed={slotCount === String(count)}
              onClick={() => setSlotCount(String(count))}
            >
              {count}
            </Chip>
          ))}
        </div>
        <SegmentedControl
          label="It calls them"
          value={slotWord}
          onChange={setSlotWord}
          options={[
            { value: 'slot', label: 'Slots' },
            { value: 'tool', label: 'Tools' },
          ]}
        />
        {savePrinter.isError && <ErrorMessage message={savePrinter.error.message} />}
      </form>
    </Modal>
  );
}
