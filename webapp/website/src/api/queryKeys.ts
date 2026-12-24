/** Every cache key, in one place, so what reads an entry and what updates it can't drift apart. */
export const queryKeys = {
  user: ['user'],
  deletionImpact: ['deletionImpact'],
  workspace: (workspaceId: string) => ['workspace', workspaceId],
  members: (workspaceId: string) => ['members', workspaceId],
  spools: (workspaceId: string) => ['spools', workspaceId],
  spool: (workspaceId: string, spoolId: string) => ['spools', workspaceId, spoolId],
  usageEvents: (workspaceId: string, spoolId: string) => ['usageEvents', workspaceId, spoolId],
};
