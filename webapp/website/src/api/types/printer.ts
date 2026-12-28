/** What is in one of a printer's slots. Slots are numbered from 1. */
export interface LoadedSlot {
  slot: number;
  spoolId: string;
  loadedAt: string;
  loadedBy: string;
}

export interface Printer {
  id: string;
  workspaceId: string;
  name: string;
  slotCount: number;
  /** What this printer calls its slots. */
  slotWord: 'slot' | 'tool';
  /** Only the slots that have a spool, in order. */
  slots: LoadedSlot[];
  createdAt: string;
  updatedAt: string;
}

export interface SlotDetails {
  loaded: LoadedSlot | null;
  /** Spools that were in this slot before, most recent first. Some may be deleted by now. */
  recentSpoolIds: string[];
}
