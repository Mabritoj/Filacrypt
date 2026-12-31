/** What the backend says has changed: which kind of thing, and the IDs it touched. */
export type Change =
  /** Spools were added, edited or deleted. */
  | { type: 'spool.changed'; spoolIds: string[] }
  /** A printer, or what is in its slots. `spoolIds` were loaded or unloaded. */
  | { type: 'printer.changed'; spoolIds: string[] }
  /** Prints took filament off `spoolIds`, or put it back. `waitingChanged`: so did the list of prints that need a spool. */
  | { type: 'print.changed'; spoolIds: string[]; waitingChanged: boolean }
  /** A project, its files or the spools chosen for it. */
  | { type: 'project.changed'; projectId: string }
  /** The person has a new notification, or one was dealt with. */
  | { type: 'notification.changed' };

export type LiveUpdate = Change & {
  workspaceId: string;
  /** The request that made the change. */
  requestId?: string;
};
