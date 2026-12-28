import { LiveUpdateService, type Change } from 'live-update-service';
import { MemberService } from 'member-service';
import { logger } from './logger.js';

const liveUpdateService = new LiveUpdateService();
const memberService = new MemberService();

/**
 * Tells everyone in the workspace that something changed, once it's saved. The
 * members are read each time, so someone who was removed hears nothing more.
 * Waited for, since Lambda stops when the response is out, but never fails the
 * request.
 */
export async function announce(workspaceId: string, change: Change): Promise<void> {
  try {
    const members = await memberService.listMemberRecords(workspaceId);
    await liveUpdateService.tell(members.map(({ userId }) => userId), workspaceId, change);
  } catch (err) {
    logger.error('Change saved but nobody was told', { workspaceId, type: change.type, error: (err as Error)?.message });
  }
}
