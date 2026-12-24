import { MATERIAL_TAGS, MATERIAL_TYPES } from '../../api/types';
import { ColorInput } from '../../components/ColorInput';
import { Field } from '../../components/Field';
import { NumberInput } from '../../components/NumberInput';
import { Select } from '../../components/Select';
import { TextInput } from '../../components/TextInput';
import { humanizeEnum } from '../../utils/format';
import { SPOOL_STATUS_LABELS, isDateField, isNumberField, type SpoolField } from './spoolForm';
import type { SpoolForm } from './useSpoolForm';
import styles from './SpoolFields.module.css';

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
  remainingWeightG: 'Weight left',
  emptyContainerWeightG: 'Empty spool',
  totalLengthMm: 'Full length',
  densityGCm3: 'Density',
  batchLot: 'Batch',
  serial: 'Serial',
  manufacturedAt: 'Made',
  materialUuid: 'Material ID',
};

export interface SpoolFieldsProps {
  form: SpoolForm;
  /** Which to show, in this order. */
  fields: SpoolField[];
}

/** Some of a spool's facts as labelled inputs, two to a row. */
export function SpoolFields({ form, fields }: SpoolFieldsProps) {
  return (
    <div className={styles.grid}>
      {fields.map((field) => (
        <Field
          key={field}
          id={form.fieldId(field)}
          label={LABELS[field]}
          error={form.errors[field]}
        >
          <SpoolControl form={form} field={field} />
        </Field>
      ))}
    </div>
  );
}

function SpoolControl({ form, field }: { form: SpoolForm; field: SpoolField }) {
  const shared = {
    value: form.values[field],
    onChange: (event: { target: { value: string } }) => form.update(field, event.target.value),
  };

  if (isNumberField(field, form.units)) {
    return (
      <NumberInput {...shared} unit={form.units[field].label} step="any" inputMode="decimal" />
    );
  }
  if (isDateField(field)) return <TextInput {...shared} type="date" />;

  switch (field) {
    case 'colorHex':
      return (
        <ColorInput value={form.values.colorHex} onChange={(hex) => form.update(field, hex)} />
      );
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
