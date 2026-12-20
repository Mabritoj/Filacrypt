import type { CustomMessageTriggerEvent } from 'aws-lambda';
import { SIGN_IN_CODE_SUBJECT, buildSignInCodeEmail } from '../util/signInCodeEmail.js';
import { logger } from '../util/logger.js';
import { traceAsync } from 'logger';

/**
 * Cognito CustomMessage trigger, triggerSource CustomMessage_Authentication
 * (the EMAIL_OTP sign-in code).
 *
 * Replaces Cognito's default email with the branded one. The code itself is
 * never seen here: the message carries Cognito's placeholder, which Cognito
 * fills in when it sends.
 */
export const handleSignInCodeMessage = traceAsync(logger, 'orchestrator', 'handleSignInCodeMessage', async (
  correlationId: string,
  event: CustomMessageTriggerEvent,
): Promise<CustomMessageTriggerEvent> => {
  logger.info('Building branded sign-in code email');

  event.response.emailSubject = SIGN_IN_CODE_SUBJECT;
  event.response.emailMessage = buildSignInCodeEmail(event.request.codeParameter);

  return event;
});
