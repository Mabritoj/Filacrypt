import * as liveChannel from 'live-channel';
import { createLogger, currentCorrelationId, traceMethods } from 'logger';

const logger = createLogger('live-update-service');

/**
 * What changed, for pages that show it. IDs only, never names or weights: the
 * page reads the change through the API, which checks who may see it.
 */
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

interface LiveUpdateServiceDeps {
  channel?: Pick<typeof liveChannel, 'sendToUser'>;
}

/**
 * Tells people's open pages that something changed.
 *
 * Only ever a doorbell: the change is saved before this is called, and a page
 * that misses a message catches up the next time it reads. So nothing here
 * fails the request; what couldn't be sent is logged.
 */
export class LiveUpdateService {
  private readonly channel: Pick<typeof liveChannel, 'sendToUser'>;

  constructor({ channel = liveChannel }: LiveUpdateServiceDeps = {}) {
    this.channel = channel;
  }

  /** Sends one message to each of these people. It carries the request's ID, so the page that made the change can skip it. */
  async tell(userIds: string[], workspaceId: string, change: Change): Promise<void> {
    const message = { ...change, workspaceId, requestId: currentCorrelationId() };
    const results = await Promise.allSettled(userIds.map((userId) => this.channel.sendToUser(userId, message)));
    const errors = results.flatMap((result) => (result.status === 'rejected' ? [(result.reason as Error)?.message] : []));
    if (errors.length > 0) {
      logger.error('Change saved but not everyone was told', { workspaceId, type: change.type, told: userIds.length - errors.length, errors });
    }
  }
}

traceMethods(LiveUpdateService, logger, 'LiveUpdateService');
