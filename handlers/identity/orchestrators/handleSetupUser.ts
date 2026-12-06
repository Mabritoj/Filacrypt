import { AccountService } from 'account-service';
import { UserService } from 'user-service';
import { success } from '../response.js';
import { parseJsonBody } from '../util/http.js';
import { logger } from '../util/logger.js';
import type { Response, SignUpClaims } from '../types.js';

const accountService = new AccountService();
const userService = new UserService();

/**
 * POST /user/setup -- first-time sign-up; idempotent, and called on every app load.
 *
 * 1. Already provisioned: self-heal the email index and return the existing
 *    account (200), whatever the body says.
 * 2. Otherwise validate the name and username, and check the username is free (409).
 * 3. Provision the account in one transaction. Losing a race against a
 *    concurrent sign-up of the same user returns the winner (200).
 */
export async function handleSetupUser(
  correlationId: string,
  claims: SignUpClaims,
  body: string | undefined,
): Promise<Response> {
  const { userId, email, emailVerified } = claims;

  const existing = await accountService.getUserAndWorkspaces(userId);
  if (existing) {
    logger.info('User already set up, returning existing data', { userId, correlationId });
    await userService.ensureEmailIndex(userId, email, correlationId);
    return success(200, existing, correlationId);
  }

  const input = userService.toSetupInput(parseJsonBody(body));
  await userService.assertUsernameAvailable(input.username, correlationId);

  const outcome = await userService.provisionUser({ userId, email, emailVerified, ...input }, correlationId);
  if (outcome.status === 'alreadyProvisioned') {
    const winner = await accountService.getUserAndWorkspaces(userId);
    return success(200, winner, correlationId);
  }

  const created = await accountService.getUserAndWorkspaces(userId);
  return success(201, created, correlationId);
}
