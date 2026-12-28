import { useEffect, useState, type FormEvent } from 'react';
import { useUpdateSpool } from '../../api/spools';
import type { Spool } from '../../api/types';
import { Button } from '../../components/Button';
import { Disclosure } from '../../components/Disclosure';
import { SidePanel } from '../../components/SidePanel';
import { Text } from '../../components/Text';
import { formatCalendarDate } from '../../utils/format';
import { SpoolFields } from '../spool-form/SpoolFields';
import {
  SPOOL_STATUS_LABELS,
  isDateField,
  isNumberField,
  splitSpoolError,
  type SpoolField,
} from '../spool-form/spoolForm';
import { useSpoolForm } from '../spool-form/useSpoolForm';
import styles from './EditSpoolPanel.module.css';

const BASICS: SpoolField[] = [
  'brand',
  'materialName',
  'materialType',
  'finish',
  'colorHex',
  'filamentDiameterMm',
];
const PRINT_SETTINGS: SpoolField[] = [
  'minNozzleTempC',
  'maxNozzleTempC',
  'minBedTempC',
  'idealChamberTempC',
  'maxVolumetricFlowMm3s',
  'partCoolingFanPct',
];
/** Folded away until needed: `name` is also what the row says. */
const FOLDED_GROUPS: { name: string; fields: SpoolField[] }[] = [
  { name: 'Storage', fields: ['status', 'storageLocation', 'openedAt'] },
  { name: 'Cost', fields: ['purchasePriceCents', 'vendor', 'purchasedAt'] },
  { name: 'Drying', fields: ['dryingTempC', 'dryingTimeMin'] },
  {
    name: 'Spool and filament',
    fields: ['netWeightG', 'emptyContainerWeightG', 'totalLengthMm', 'densityGCm3'],
  },
  {
    name: 'Batch and material ID',
    fields: ['batchLot', 'serial', 'manufacturedAt', 'materialUuid'],
  },
];

const SHOWN = [...BASICS, ...PRINT_SETTINGS, ...FOLDED_GROUPS.flatMap((group) => group.fields)];

const groupsWith = (fields: SpoolField[]) =>
  FOLDED_GROUPS.filter((group) => group.fields.some((field) => fields.includes(field))).map(
    (group) => group.name,
  );

export interface EditSpoolPanelProps {
  workspaceId: string;
  spool: Spool;
  /** Start at this field, with its group open. */
  focusField?: SpoolField;
  /** Leave out for someone who may not delete it. */
  onDelete?: () => void;
  onClose: () => void;
}

/** Everything about a spool except how much is left, which has its own slider. */
export function EditSpoolPanel({
  workspaceId,
  spool,
  focusField,
  onDelete,
  onClose,
}: EditSpoolPanelProps) {
  const updateSpool = useUpdateSpool(workspaceId);
  const form = useSpoolForm(spool);
  const [openGroups, setOpenGroups] = useState<string[]>(() =>
    focusField ? groupsWith([focusField]) : [],
  );

  const focusId = focusField && form.fieldId(focusField);
  useEffect(() => {
    if (focusId) document.getElementById(focusId)?.focus();
  }, [focusId]);

  function setGroupOpen(name: string, open: boolean) {
    setOpenGroups((current) =>
      open ? [...new Set([...current, name])] : current.filter((group) => group !== name),
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const onInvalid = (fields: SpoolField[]) =>
      setOpenGroups((current) => [...new Set([...current, ...groupsWith(fields)])]);
    const updates = form.submit(element, { onInvalid });
    if (!updates) return;
    if (Object.keys(updates).length === 0) return onClose();
    updateSpool.mutate(
      { id: spool.id, updates },
      {
        onSuccess: onClose,
        onError: (error) =>
          form.showErrors(splitSpoolError(error, SHOWN).errors, element, onInvalid),
      },
    );
  }

  /** The filled-in values of a folded group, in the order of its fields. */
  function summary(fields: SpoolField[]) {
    const { values, units } = form;
    const filled = fields
      .filter((field) => values[field].trim() !== '')
      .map((field) => {
        const value = values[field];
        if (field === 'netWeightG') return `${value} g when full`;
        if (isNumberField(field, units)) return `${value} ${units[field].label}`;
        if (isDateField(field)) return formatCalendarDate(value);
        return field === 'status' ? SPOOL_STATUS_LABELS[value as Spool['status']] : value;
      });
    return filled.length > 0 ? filled.join(', ') : 'Not filled in';
  }

  return (
    <SidePanel
      title="Edit spool"
      onClose={onClose}
      closeOnEscape={!updateSpool.isPending}
      closeOnBackdropClick={!form.changed}
      error={splitSpoolError(updateSpool.error, SHOWN).message}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={updateSpool.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={form.id} loading={updateSpool.isPending}>
            {updateSpool.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id={form.id} onSubmit={handleSubmit} noValidate>
        <section className={styles.section}>
          <Text variant="title" as="h3">
            Basics
          </Text>
          <SpoolFields form={form} fields={BASICS} />
        </section>
        <section className={styles.section}>
          <Text variant="title" as="h3">
            Print settings
          </Text>
          <SpoolFields form={form} fields={PRINT_SETTINGS} />
        </section>
        {FOLDED_GROUPS.map(({ name, fields }) => (
          <Disclosure
            key={name}
            title={name}
            summary={summary(fields)}
            open={openGroups.includes(name)}
            onOpenChange={(open) => setGroupOpen(name, open)}
          >
            <SpoolFields form={form} fields={fields} />
          </Disclosure>
        ))}
        {onDelete && (
          <div className={styles.end}>
            <Button variant="destructive" onClick={onDelete} disabled={updateSpool.isPending}>
              Delete spool
            </Button>
          </div>
        )}
      </form>
    </SidePanel>
  );
}
