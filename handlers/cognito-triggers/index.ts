import { randomUUID } from 'crypto';
import type { CustomMessageTriggerEvent } from 'aws-lambda';
import { handleSignInCodeMessage } from './orchestrators/handleSignInCodeMessage.js';
import { logger } from './util/logger.js';

/**
 * Entry point for the user pool's CustomMessage trigger. Only the sign-in code
 * email is customised; for every other trigger source the event goes back
 * unchanged, so Cognito sends its default message. An error is logged and
 * re-thrown, which makes Cognito fail the flow.
 */
export const handler = async (event: CustomMessageTriggerEvent): Promise<CustomMessageTriggerEvent> => {
  // Triggers carry no request headers, so there is no incoming ID to honour.
  const correlationId = randomUUID();
  logger.info('Cognito trigger received', { correlationId, triggerSource: event.triggerSource });

  try {
    if (event.triggerSource === 'CustomMessage_Authentication') {
      return await handleSignInCodeMessage(correlationId, event);
    }

    logger.info('No custom handling for trigger source, using Cognito default', {
      correlationId,
      triggerSource: event.triggerSource,
    });
    return event;
  } catch (err) {
    logger.error('Cognito trigger failed', {
      correlationId,
      triggerSource: event.triggerSource,
      errorName: (err as Error)?.name,
      errorMessage: (err as Error)?.message,
    });
    throw err;
  }
};
