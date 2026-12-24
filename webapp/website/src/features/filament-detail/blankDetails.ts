import type { Spool } from '../../api/types';
import type { SpoolField } from '../spool-form/spoolForm';

/** Facts worth filling in, and what the button to do it says. */
export const WORTH_ADDING: [field: SpoolField & keyof Spool, label: string][] = [
  ['storageLocation', 'Location'],
  ['openedAt', 'Opened date'],
  ['purchasePriceCents', 'Price'],
  ['vendor', 'Vendor'],
  ['batchLot', 'Batch'],
  ['serial', 'Serial'],
];

export const isBlank = (value: unknown) => value === undefined || value === null || value === '';

/** Whether anything worth filling in is still blank. */
export function hasBlankDetails(spool: Spool): boolean {
  return WORTH_ADDING.some(([field]) => isBlank(spool[field]));
}
