export type PrintOutcome = 'finished' | 'failed' | 'cancelled' | 'unknown';

/** What to know, or to check, about a print's use of a spool. */
export type PrintFlag =
  | 'already_weighed'
  | 'weighed_during_print'
  | 'spool_changed'
  | 'other_material'
  | 'ran_out'
  | 'restarted';

/** Where a print ran, as the printer was called then. `slotWord` is absent for one with a single slot. */
export interface PrintPlace {
  printerName: string;
  slotWord?: 'slot' | 'tool';
  slot: number;
}

/** Part of a print that is waiting for someone to say which spool it used. */
export interface WaitingPart extends PrintPlace {
  printId: string;
  printerId: string;
  name: string;
  outcome: PrintOutcome;
  usedWeightG: number;
  /** What the printer said was in the slot. */
  materialType?: string;
  endedAt: string;
}

export interface NewPrint {
  /** Our own ID for it: sending the same one again changes nothing. */
  printId: string;
  printerId: string;
  name: string;
  outcome: PrintOutcome;
  endedAt: string;
  used: { slot: number; grams: number; spoolId: string }[];
}
