import type { FilamentPermissions, Workspace } from '../api/types';

/** Who may manage the workspace itself: its members, settings and printers. */
export function isOwnerOrAdmin(workspace: Workspace | undefined): boolean {
  return workspace?.callerRole === 'owner' || workspace?.callerRole === 'admin';
}

/**
 * Mirrors the backend's assertFilamentPermission (layers/common/src/workspace-auth)
 * -- owner/admin get implicit full access, a `member` is checked against the
 * granted filamentPermissions. Was hand-duplicated across InventoryHome.tsx
 * and FilamentDetail.tsx; centralized here so the three call sites (and the
 * backend rule) can't drift apart.
 */
export function canFilament(
  workspace: Workspace | undefined,
  action: keyof FilamentPermissions,
): boolean {
  return isOwnerOrAdmin(workspace) || Boolean(workspace?.callerFilamentPermissions?.[action]);
}
