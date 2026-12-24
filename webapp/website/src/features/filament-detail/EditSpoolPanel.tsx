import { useEffect, useId, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useUpdateSpool } from '../../api/spools';
import { usePreferences } from '../../api/user';
import { MATERIAL_TAGS, MATERIAL_TYPES } from '../../api/types';
import type { Spool } from '../../api/types';
import { Button } from '../../components/Button';
import { ColorInput } from '../../components/ColorInput';
import { Disclosure } from '../../components/Disclosure';
import { Field } from '../../components/Field';
import { NumberInput } from '../../components/NumberInput';
import { Select } from '../../components/Select';
import { SidePanel } from '../../components/SidePanel';
import { Text } from '../../components/Text';
import { TextInput } from '../../components/TextInput';
import { formatCalendarDate, humanizeEnum } from '../../utils/format';
import {
  SPOOL_STATUS_LABELS,
  isDateField,
  isNumberField,
  numberUnits,
  toFormValues,
  toSpoolUpdates,
  validateSpoolForm,
  type SpoolField,
  type SpoolFormErrors,
  type SpoolFormValues,
} from './spoolForm';
import styles from './EditSpoolPanel.module.css';

const LABELS: Record<SpoolField, string> = {
  brand: 'Brand',
  materialName: 'Name',
  materialType: 'Material',
  finish: 'Finish',
  colorHex: 'Color',
  filamentDiameterMm: 'Diameter',
  minNozzleTempC: 'Nozzle from',
  maxNozzleTempC: 'Nozzle to',
  minBedTempC: 'Bed',
  idealChamberTempC: 'Chamber',
  maxVolumetricFlowMm3s: 'Flow limit',
  partCoolingFanPct: 'Fan',
  status: 'Status',
  storageLocation: 'Location',
  openedAt: 'Opened',
  purchasePriceCents: 'Price',
  vendor: 'Vendor',
  purchasedAt: 'Bought',
  dryingTempC: 'Temperature',
  dryingTimeMin: 'Time',
  netWeightG: 'Full weight',
  emptyContainerWeightG: 'Empty spool',
  totalLengthMm: 'Full length',
  densityGCm3: 'Density',
  batchLot: 'Batch',
  serial: 'Serial',
  manufacturedAt: 'Made',
  materialUuid: 'Material ID',
};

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
  const preferences = usePreferences();
  const updateSpool = useUpdateSpool(workspaceId);
  const formId = useId();
  const [initial] = useState(() => toFormValues(spool, preferences));
  const [values, setValues] = useState<SpoolFormValues>(initial);
  const [errors, setErrors] = useState<SpoolFormErrors>({});
  const [openGroups, setOpenGroups] = useState<string[]>(() =>
    focusField ? groupsWith([focusField]) : [],
  );
  const units = numberUnits(preferences);
  const inputId = (field: SpoolField) => `${formId}-${field}`;
  const changed = JSON.stringify(values) !== JSON.stringify(initial);

  const focusId = focusField && inputId(focusField);
  useEffect(() => {
    if (focusId) document.getElementById(focusId)?.focus();
  }, [focusId]);

  function update(field: SpoolField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      // Either end of the range can put it right.
      ...(field === 'minNozzleTempC' && { maxNozzleTempC: undefined }),
    }));
  }

  function setGroupOpen(name: string, open: boolean) {
    setOpenGroups((current) =>
      open ? [...new Set([...current, name])] : current.filter((group) => group !== name),
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validateSpoolForm(values, spool, preferences);
    // A number input reports half-typed text ("1e") as empty, which would
    // otherwise be saved as clearing the field.
    for (const input of event.currentTarget.querySelectorAll('input')) {
      if (input.validity.badInput) {
        found[input.id.slice(formId.length + 1) as SpoolField] = 'Enter a number.';
      }
    }
    const invalid = Object.keys(found) as SpoolField[];
    if (invalid.length > 0) {
      // Rendered right away, so a field in a folded group can take the focus.
      flushSync(() => {
        setErrors(found);
        setOpenGroups((current) => [...new Set([...current, ...groupsWith(invalid)])]);
      });
      event.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    const updates = toSpoolUpdates(initial, values, spool, preferences);
    if (Object.keys(updates).length === 0) return onClose();
    updateSpool.mutate({ id: spool.id, updates }, { onSuccess: onClose });
  }

  function control(field: SpoolField) {
    const shared = {
      value: values[field],
      onChange: (event: { target: { value: string } }) => update(field, event.target.value),
    };
    if (isNumberField(field, units)) {
      return <NumberInput {...shared} unit={units[field].label} step="any" inputMode="decimal" />;
    }
    if (isDateField(field)) return <TextInput {...shared} type="date" />;
    switch (field) {
      case 'colorHex':
        return <ColorInput value={values.colorHex} onChange={(hex) => update('colorHex', hex)} />;
      case 'materialType':
        return (
          <Select {...shared}>
            {MATERIAL_TYPES.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </Select>
        );
      case 'finish':
        return (
          <Select {...shared}>
            <option value="">None</option>
            {MATERIAL_TAGS.map((tag) => (
              <option key={tag} value={tag}>
                {humanizeEnum(tag)}
              </option>
            ))}
          </Select>
        );
      case 'status':
        return (
          <Select {...shared}>
            {Object.entries(SPOOL_STATUS_LABELS).map(([status, label]) => (
              <option key={status} value={status}>
                {label}
              </option>
            ))}
          </Select>
        );
      default:
        return <TextInput {...shared} autoComplete="off" />;
    }
  }

  function grid(fields: SpoolField[]) {
    return (
      <div className={styles.grid}>
        {fields.map((field) => (
          <Field key={field} id={inputId(field)} label={LABELS[field]} error={errors[field]}>
            {control(field)}
          </Field>
        ))}
      </div>
    );
  }

  /** The filled-in values of a folded group, in the order of its fields. */
  function summary(fields: SpoolField[]) {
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
      closeOnBackdropClick={!changed}
      error={updateSpool.error?.message}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={updateSpool.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={updateSpool.isPending}>
            {updateSpool.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate>
        <section className={styles.section}>
          <Text variant="title" as="h3">
            Basics
          </Text>
          {grid(BASICS)}
        </section>
        <section className={styles.section}>
          <Text variant="title" as="h3">
            Print settings
          </Text>
          {grid(PRINT_SETTINGS)}
        </section>
        {FOLDED_GROUPS.map(({ name, fields }) => (
          <Disclosure
            key={name}
            title={name}
            summary={summary(fields)}
            open={openGroups.includes(name)}
            onOpenChange={(open) => setGroupOpen(name, open)}
          >
            {grid(fields)}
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
