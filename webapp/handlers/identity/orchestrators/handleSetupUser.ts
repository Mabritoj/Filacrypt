import { AccountService } from 'account-service';
import { UserService } from 'user-service';
import { success } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import { logger } from '../util/logger.js';
import type { Response, SignUpClaims } from '../types.js';
import { traceAsync } from 'logger';

const accountService = new AccountService();
const userService = new UserService();

/**
 * POST /user/setup -- first-time sign-up; idempotent, and called on every app load.
 *
 * 1. Already provisioned: return the existing account (200), whatever the
 *    body says. The email index is self-healed in the same parallel round.
 * 2. Otherwise validate the name and username, and check the username is free (409).
 * 3. Provision the account in one transaction and answer 201 from what it
 *    wrote. Losing a race against a concurrent sign-up of the same user
 *    returns the winner (200), read consistently.
 */
export const handleSetupUser = traceAsync(logger, 'orchestrator', 'handleSetupUser', async (
  correlationId: string,
  claims: SignUpClaims,
  body: string | undefined,
): Promise<Response> => {
  const { userId, email, emailVerified } = claims;

  // One parallel round on every app load. The email-index check does nothing
  // for a user who has no profile yet.
  const [existing] = await Promise.all([
    accountService.getUserAndWorkspaces(userId),
    userService.ensureEmailIndex(userId, email),
  ]);
  if (existing) {
    logger.info('User already set up, returning existing data', { userId });
    return success(200, existing, correlationId);
  }

  const input = userService.toSetupInput(parseJsonBody(body));
  await userService.assertUsernameAvailable(input.username);

  const outcome = await userService.provisionUser({ userId, email, emailVerified, ...input });
  if (outcome.status === 'alreadyProvisioned') {
    // The winning request's profile was committed moments ago: only a
    // consistent read is guaranteed to see it.
    const winner = await accountService.getUserAndWorkspaces(userId, { consistentProfile: true });
    if (!winner) throw new Error('Lost the sign-up race, but the winning profile is not readable');
    return success(200, winner, correlationId);
  }

  // Built from what the transaction wrote, not re-read: the user -> workspaces
  // index (GSI1) is eventually consistent, so a re-read could return no
  // workspaces yet, and the website uses workspaceIds[0] as the current one.
  return success(201, { user: outcome.user, workspaceIds: [outcome.workspaceId] }, correlationId);
});
