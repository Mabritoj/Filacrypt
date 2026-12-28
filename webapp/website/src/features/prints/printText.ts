import type { PrintFlag, PrintOutcome, PrintPlace, UsageEvent } from '../../api/types';

/** Where a print ran: "MK3.9, slot 2", or only the name of a printer with one slot. */
export const printPlaceLabel = ({ printerName, slotWord, slot }: PrintPlace) =>
  slotWord ? `${printerName}, ${slotWord} ${slot}` : printerName;

/** How a print ended, when it wasn't a clean finish. */
export const OUTCOME_LABELS: Record<PrintOutcome, string | undefined> = {
  finished: undefined,
  failed: 'Failed',
  cancelled: 'Cancelled',
  unknown: 'Outcome unknown',
};

const FLAG_TEXT: Record<PrintFlag, string> = {
  already_weighed: 'Not subtracted, since the spool was weighed after this print.',
  weighed_during_print: 'The spool was weighed during this print. Part of it may count twice.',
  spool_changed: 'The spool was changed during this print. Move what the other one used.',
  other_material: 'The printer reported another material. Check that this is the right spool.',
  ran_out: 'It used more than this spool had left. Check that this is the right spool.',
  restarted: 'The printer restarted, so some of what it used may be missing.',
};

/** What there is to say about a print's row in a spool's history. */
export const describeFlags = ({ flags = [], reportedMaterial }: UsageEvent) =>
  flags.map((flag) => ({
    flag,
    text:
      flag === 'other_material' && reportedMaterial
        ? FLAG_TEXT[flag].replace('another material', reportedMaterial)
        : FLAG_TEXT[flag],
    /** Whether someone should look at it, rather than just know. */
    needsCheck: flag !== 'already_weighed',
  }));
