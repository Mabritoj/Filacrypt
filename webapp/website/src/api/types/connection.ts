/** What someone said a connection's printer is: nothing yet, one of ours, or left out. */
export type MatchStatus = 'waiting' | 'matched' | 'left_out';

/** A printer as a connection sees it. `id` is the connection's own. */
export interface ConnectionPrinter {
  id: string;
  name: string;
  slotCount: number;
  slotWord: 'slot' | 'tool';
  status: MatchStatus;
  /** Our printer, when `matched`. */
  printerId?: string;
}

/** Another program that may load spools and report prints. */
export interface Connection {
  id: string;
  workspaceId: string;
  name: string;
  createdBy: string;
  createdAt: string;
  lastUsedAt?: string;
  printers: ConnectionPrinter[];
}
