import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useUsageEvents } from '../../api/usageEvents';
import { usePreferences } from '../../api/user';
import type { PrintOutcome, Spool, UsageEvent } from '../../api/types';
import { Card } from '../../components/Card';
import { ErrorMessage } from '../../components/ErrorMessage';
import { LoadingSpool } from '../../components/LoadingSpool';
import { IconButton } from '../../components/IconButton';
import { ChevronDownIcon, MoreIcon } from '../../components/icons';
import { Menu, MenuGroup, MenuItem } from '../../components/Menu';
import { Text } from '../../components/Text';
import { cx } from '../../utils/cx';
import { formatDay, formatDuration } from '../../utils/format';
import { formatExactWeight, formatUsedWeight, type WeightUnit } from '../../utils/units';
import { ChooseSpoolPanel } from './ChooseSpoolPanel';
import { describeFlags, OUTCOME_LABELS, printPlaceLabel } from './printText';
import styles from './UsageHistory.module.css';

/** An event that came from a print, which then has all of a print's facts. */
type PrintEvent = UsageEvent &
  Required<
    Pick<
      UsageEvent,
      'printId' | 'printJobName' | 'printerId' | 'printerName' | 'slot' | 'usedWeightG'
    >
  > & { outcome: PrintOutcome };

type Entry =
  | { kind: 'print'; event: PrintEvent }
  /** Cancelled prints one after the other, on one line that opens. */
  | { kind: 'cancelled'; events: PrintEvent[] }
  | { kind: 'weight'; event: UsageEvent }
  /** Without a weight for a spool from before weights were recorded. */
  | { kind: 'added'; occurredAt: string; leftG?: number };

const isPrint = (event: UsageEvent): event is PrintEvent => event.printId !== undefined;
/** Cancelled, with nothing about it that someone should see. */
const isFoldable = (event: UsageEvent): event is PrintEvent =>
  isPrint(event) &&
  event.outcome === 'cancelled' &&
  !describeFlags(event).some(({ needsCheck }) => needsCheck);

/** Newest first, ending with the day the spool was added. */
function toEntries(spool: Spool, events: UsageEvent[]): Entry[] {
  const entries: Entry[] = [];
  for (const event of [...events].reverse()) {
    const previous = entries.at(-1);
    if (isFoldable(event) && previous?.kind === 'cancelled') {
      previous.events.push(event);
    } else if (isFoldable(event)) {
      entries.push({ kind: 'cancelled', events: [event] });
    } else if (isPrint(event)) {
      entries.push({ kind: 'print', event });
    } else if (event.usedWeightG === undefined) {
      const { occurredAt, remainingWeightG: leftG } = event;
      entries.push({ kind: 'added', occurredAt, leftG });
    } else {
      entries.push({ kind: 'weight', event });
    }
  }
  if (!entries.some(({ kind }) => kind === 'added')) {
    entries.push({ kind: 'added', occurredAt: spool.createdAt });
  }
  return entries;
}

export interface UsageHistoryProps {
  workspaceId: string;
  spool: Spool;
  /** Whether to offer moving a print to another spool. */
  canUpdate: boolean;
}

/** What a spool was used for: every print, and every weight set by hand. */
export function UsageHistory({ workspaceId, spool, canUpdate }: UsageHistoryProps) {
  const { weightUnit } = usePreferences();
  const { data: events, isLoadingError, refetch } = useUsageEvents(workspaceId, spool.id);
  const [moving, setMoving] = useState<PrintEvent | null>(null);

  // A notification links straight here, also from the same page.
  const cardRef = useRef<HTMLElement>(null);
  const { hash, key: visit } = useLocation();
  const isLoaded = events !== undefined;
  useEffect(() => {
    if (hash === '#history' && isLoaded) cardRef.current?.scrollIntoView();
  }, [hash, visit, isLoaded]);

  const usedG = (events ?? []).reduce((total, event) => total + (event.usedWeightG ?? 0), 0);
  const printCount = new Set(events?.filter(isPrint).map(({ printId }) => printId)).size;
  const totals = [
    usedG > 0 && `${formatExactWeight(usedG, weightUnit)} used`,
    printCount > 0 && `${printCount} ${printCount === 1 ? 'print' : 'prints'}`,
  ].filter(Boolean);
  const entries = events && toEntries(spool, events);
  const printRow = (event: PrintEvent) => (
    <PrintRow
      key={event.id}
      event={event}
      weightUnit={weightUnit}
      onMove={canUpdate ? () => setMoving(event) : undefined}
    />
  );

  return (
    <Card as="section" padding="none" className={styles.card} id="history" ref={cardRef}>
      <div className={styles.header}>
        <Text variant="title" as="h2">
          Usage history
        </Text>
        <Text variant="bodySm" tone="muted" as="span">
          {totals.join(', ')}
        </Text>
      </div>
      {isLoadingError && (
        <div className={styles.notice}>
          <ErrorMessage message="The history didn't load." onRetry={() => void refetch()} />
        </div>
      )}
      {!entries && !isLoadingError && (
        <div className={styles.notice}>
          <LoadingSpool message="Loading the history…" size="sm" />
        </div>
      )}
      {entries && (
        <ul
          className={cx(
            styles.list,
            entries.some(({ kind }) => kind === 'print' || kind === 'cancelled') &&
              styles.withAction,
          )}
        >
          {entries.map((entry) => {
            switch (entry.kind) {
              case 'print':
                return printRow(entry.event);
              case 'cancelled':
                return entry.events.length === 1 ? (
                  printRow(entry.events[0])
                ) : (
                  <CancelledPrints
                    // The oldest one stays when another is added.
                    key={entry.events[entry.events.length - 1].id}
                    events={entry.events}
                    weightUnit={weightUnit}
                  >
                    {entry.events.map(printRow)}
                  </CancelledPrints>
                );
              case 'weight': {
                const { id, occurredAt, usedWeightG = 0, remainingWeightG } = entry.event;
                const grams = formatExactWeight(Math.abs(usedWeightG), weightUnit);
                return (
                  <Row
                    key={id}
                    occurredAt={occurredAt}
                    title="Weight updated"
                    detail={usedWeightG < 0 ? 'Added back by hand' : 'By hand'}
                    used={usedWeightG < 0 ? `+${grams}` : grams}
                    leftG={remainingWeightG}
                    weightUnit={weightUnit}
                  />
                );
              }
              case 'added':
                return (
                  <Row
                    key="added"
                    occurredAt={entry.occurredAt}
                    title="Added"
                    leftG={entry.leftG}
                    weightUnit={weightUnit}
                  />
                );
            }
          })}
        </ul>
      )}
      {events?.length === 0 && (
        <Text variant="bodySm" tone="muted" as="p" className={styles.hint}>
          Prints and new weights are added here.
        </Text>
      )}
      {moving && (
        <ChooseSpoolPanel
          workspaceId={workspaceId}
          print={{ ...moving, name: moving.printJobName }}
          from={spool}
          onClose={() => setMoving(null)}
        />
      )}
    </Card>
  );
}

interface PrintRowProps {
  event: PrintEvent;
  weightUnit: WeightUnit;
  onMove?: () => void;
}

function PrintRow({ event, weightUnit, onMove }: PrintRowProps) {
  const { printJobName, outcome, durationMin, usedWeightG, connectionName } = event;
  const outcomeLabel = OUTCOME_LABELS[outcome];
  const menuLabel = `${printJobName} options`;
  return (
    <Row
      occurredAt={event.occurredAt}
      title={printJobName}
      detail={
        <>
          {[
            printPlaceLabel(event),
            durationMin && formatDuration(durationMin),
            connectionName && `via ${connectionName}`,
          ]
            .filter(Boolean)
            .join(' · ')}
          {outcomeLabel && (
            <>
              {' · '}
              <Text variant="meta" tone={outcome === 'unknown' ? 'muted' : 'destructive'}>
                {outcomeLabel}
              </Text>
            </>
          )}
        </>
      }
      notes={
        event.flags &&
        describeFlags(event).map(({ flag, text, needsCheck }) => (
          <Text key={flag} variant="meta" as="p" tone={needsCheck ? 'warning' : 'muted'}>
            {text}
          </Text>
        ))
      }
      used={formatUsedWeight(usedWeightG, weightUnit)}
      leftG={event.remainingWeightG}
      weightUnit={weightUnit}
      action={
        onMove && (
          <Menu
            label={menuLabel}
            trigger={(triggerProps) => (
              <IconButton {...triggerProps} label={menuLabel} icon={<MoreIcon size={18} />} />
            )}
          >
            <MenuGroup>
              <MenuItem onClick={onMove}>Move to another spool</MenuItem>
            </MenuGroup>
          </Menu>
        )
      }
    />
  );
}

interface CancelledPrintsProps {
  /** Newest first. */
  events: PrintEvent[];
  weightUnit: WeightUnit;
  /** A row for each. */
  children: ReactNode;
}

function CancelledPrints({ events, weightUnit, children }: CancelledPrintsProps) {
  const [open, setOpen] = useState(false);
  const title = `${events.length} cancelled prints`;
  const [first, last] = [
    formatDay(events[events.length - 1].occurredAt),
    formatDay(events[0].occurredAt),
  ];
  return (
    <>
      <Row
        occurredAt={events[0].occurredAt}
        title={title}
        detail={first === last ? undefined : `Since ${first}`}
        used={formatUsedWeight(
          events.reduce((sum, { usedWeightG }) => sum + usedWeightG, 0),
          weightUnit,
        )}
        leftG={events[0].remainingWeightG}
        weightUnit={weightUnit}
        action={
          <IconButton
            label={open ? `Hide ${title}` : `Show ${title}`}
            aria-expanded={open}
            icon={<ChevronDownIcon size={18} />}
            className={cx(styles.chevron, open && styles.open)}
            onClick={() => setOpen(!open)}
          />
        }
      />
      {open && (
        <li className={styles.folded}>
          <ul className={cx(styles.list, styles.withAction)} aria-label={title}>
            {children}
          </ul>
        </li>
      )}
    </>
  );
}

interface RowProps {
  occurredAt: string;
  title: string;
  detail?: ReactNode;
  notes?: ReactNode;
  used?: string;
  leftG?: number;
  weightUnit: WeightUnit;
  action?: ReactNode;
}

function Row({ occurredAt, title, detail, notes, used, leftG, weightUnit, action }: RowProps) {
  return (
    <li className={styles.row}>
      <Text tone="muted" as="time" dateTime={occurredAt} className={styles.date}>
        {formatDay(occurredAt)}
      </Text>
      <div className={styles.what}>
        <Text as="p" className={styles.title}>
          {title}
        </Text>
        {detail && (
          <Text variant="meta" as="p">
            {detail}
          </Text>
        )}
      </div>
      <div className={styles.amounts}>
        <Text as="span" className={styles.used}>
          {used}
        </Text>
        {leftG !== undefined && (
          <Text tone="muted" as="span">
            {formatExactWeight(leftG, weightUnit)} left
          </Text>
        )}
      </div>
      {action && <div className={styles.action}>{action}</div>}
      {notes && <div className={styles.notes}>{notes}</div>}
    </li>
  );
}
