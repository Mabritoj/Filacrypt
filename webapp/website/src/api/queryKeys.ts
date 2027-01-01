/** Every cache key, in one place, so what reads an entry and what updates it can't drift apart. */
export const queryKeys = {
  user: ['user'],
  deletionImpact: ['deletionImpact'],
  workspace: (workspaceId: string) => ['workspace', workspaceId],
  members: (workspaceId: string) => ['members', workspaceId],
  spools: (workspaceId: string) => ['spools', workspaceId],
  spool: (workspaceId: string, spoolId: string) => ['spools', workspaceId, spoolId],
  printers: (workspaceId: string) => ['printers', workspaceId],
  slot: (workspaceId: string, printerId: string, slot: number) => [
    'printers',
    workspaceId,
    printerId,
    slot,
  ],
  projects: (workspaceId: string) => ['projects', workspaceId],
  project: (workspaceId: string, projectId: string) => ['projects', workspaceId, projectId],
  /** The shapes in a file. A file never changes, a new version is another one. */
  shapes: (workspaceId: string, fileId: string) => ['shapes', workspaceId, fileId],
  /** Pictures of the beds of a model that isn't added yet. */
  newBeds: (name: string, bytes: number) => ['newBeds', name, bytes],
  /** The beds of each filament in a file, for one that was added before they were read. */
  beds: (workspaceId: string, fileId: string) => ['beds', workspaceId, fileId],
  /** Models on their way to be stored. */
  modelUploads: (workspaceId: string) => ['modelUploads', workspaceId],
  /** Every spool's history. */
  histories: (workspaceId: string) => ['usageEvents', workspaceId],
  usageEvents: (workspaceId: string, spoolId: string) => ['usageEvents', workspaceId, spoolId],
  connections: (workspaceId: string) => ['connections', workspaceId],
  notifications: (workspaceId: string) => ['notifications', workspaceId],
  notificationSettings: ['notificationSettings'],
  waitingPrints: (workspaceId: string) => ['waitingPrints', workspaceId],
};

/**
 * For what a printer or someone else can change while the page is open: kept
 * between pages, and fetched again when the person comes back to the tab.
 */
export const refetchOnReturn = { staleTime: Infinity, refetchOnWindowFocus: 'always' } as const;
