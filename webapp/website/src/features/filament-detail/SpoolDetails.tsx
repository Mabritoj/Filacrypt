import { usePreferences } from '../../api/user';
import type { Spool, UserPreferences } from '../../api/types';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { PlusIcon } from '../../components/icons';
import { Text } from '../../components/Text';
import { formatCalendarDate } from '../../utils/format';
import { formatCurrency, formatWeight } from '../../utils/units';
import { WORTH_ADDING, hasBlankDetails, isBlank } from './blankDetails';
import { SPOOL_STATUS_LABELS, type SpoolField } from '../spool-form/spoolForm';
import styles from './SpoolDetails.module.css';

type Row = [label: string, value: string];

function detailGroups(spool: Spool, { currency, weightUnit }: UserPreferences) {
  const { purchasePriceCents: price, netWeightG, remainingWeightG } = spool;
  const priced = price !== undefined && netWeightG > 0;
  const rows = (...all: [label: string, value: string | false | undefined][]) =>
    all.filter((row): row is Row => Boolean(row[1]));
  const date = (iso: string | undefined) => iso && formatCalendarDate(iso);

  return [
    {
      title: 'Storage',
      rows: rows(
        ['Status', SPOOL_STATUS_LABELS[spool.status]],
        ['Location', spool.storageLocation],
        ['Opened', date(spool.openedAt)],
      ),
    },
    {
      title: 'Cost',
      rows: rows(
        ['Paid', price !== undefined && formatCurrency(price, currency)],
        ['Per kg', priced && formatCurrency((price / netWeightG) * 1000, currency)],
        ['Value left', priced && formatCurrency((price * remainingWeightG) / netWeightG, currency)],
        ['From', spool.vendor],
        ['Bought', date(spool.purchasedAt)],
      ),
    },
    {
      title: 'Spool and batch',
      rows: rows(
        ['Batch', spool.batchLot],
        ['Serial', spool.serial],
        ['Made', date(spool.manufacturedAt)],
        [
          'Empty spool',
          !!spool.emptyContainerWeightG && formatWeight(spool.emptyContainerWeightG, weightUnit),
        ],
        ['Density', !!spool.densityGCm3 && `${spool.densityGCm3} g/cm³`],
        // Enough of it to tell two apart; the edit panel has the rest.
        [
          'Material ID',
          spool.materialUuid && spool.materialUuid.length > 16
            ? `${spool.materialUuid.slice(0, 8)}…${spool.materialUuid.slice(-4)}`
            : spool.materialUuid,
        ],
      ),
    },
  ];
}

export interface SpoolDetailsProps {
  spool: Spool;
  /** Opens the edit panel at a field that's still blank. Leave out for someone who may not edit. */
  onAdd?: (field: SpoolField) => void;
}

/**
 * Where a spool is, what it cost and where it came from. While something is
 * still blank it's one short card, with a button for each blank; once it's all
 * there, a card per subject.
 */
export function SpoolDetails({ spool, onAdd }: SpoolDetailsProps) {
  const groups = detailGroups(spool, usePreferences());

  if (!hasBlankDetails(spool)) {
    return (
      <div className={styles.groups}>
        {groups.map(({ title, rows }) => (
          <Card key={title} as="section" padding="none" className={styles.card}>
            <Text variant="title" as="h2">
              {title}
            </Text>
            <Rows rows={rows} />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <Card as="section" padding="none" className={styles.card}>
      <Text variant="title" as="h2">
        Details
      </Text>
      <Rows rows={groups.flatMap((group) => group.rows)} />
      {onAdd && (
        <div className={styles.blanks}>
          <Text variant="bodySm" tone="muted" as="p">
            Not filled in yet
          </Text>
          <div className={styles.blankButtons}>
            {WORTH_ADDING.filter(([field]) => isBlank(spool[field])).map(([field, label]) => (
              <Button
                key={field}
                variant="dashed"
                icon={<PlusIcon size={12} />}
                aria-label={`Add ${label.toLowerCase()}`}
                onClick={() => onAdd(field)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl className={styles.rows}>
      {rows.map(([label, value]) => (
        <div key={label} className={styles.row}>
          <Text tone="muted" as="dt">
            {label}
          </Text>
          <Text as="dd" className={styles.value}>
            {value}
          </Text>
        </div>
      ))}
    </dl>
  );
}
