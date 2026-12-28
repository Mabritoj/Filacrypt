import type { Writable } from 'stream';
import { isDomainError } from 'domain-errors';
import { correlationIdFor, parseJsonBody } from 'event-utils';
import { runWithCorrelationId, traceRequest } from 'logger';
import { verifyBearerToken, UnauthorizedError } from 'workspace-auth';
import { handleChat } from './orchestrators/handleChat.js';
import { CHAT_LIMITS, parseChatRequest } from './util/input.js';
import { NdjsonWriter } from './util/stream.js';
import { logger } from './util/logger.js';
import type { ChatEvent } from './types.js';

/**
 * Web layer for the chat Function URL. A Function URL can't use the HTTP
 * API's JWT authorizer, so the Cognito ID token is verified here. The
 * response is always a 200 NDJSON stream: failures are reported in-band as an
 * `error` event, followed by `done`. One correlation ID per call (the Function
 * URL's request ID) tags every log line and the stream's X-Correlation-Id.
 */
export const handler = awslambda.streamifyResponse((event: unknown, responseStream: Writable) => {
  const e = event as ChatEvent;
  const correlationId = correlationIdFor(e);
  return runWithCorrelationId(correlationId, () => traceRequest(logger, {}, () => answer(e, correlationId, responseStream)));
});

async function answer(e: ChatEvent, correlationId: string, responseStream: Writable): Promise<void> {
  const stream = awslambda.HttpResponseStream.from(responseStream, {
    statusCode: 200,
    headers: { 'Content-Type': 'application/x-ndjson', 'X-Correlation-Id': correlationId },
  });
  const writer = new NdjsonWriter({ write: (chunk) => stream.write(chunk) });

  try {
    const userId = await verifyBearerToken(e.headers?.authorization ?? e.headers?.Authorization);
    const { workspaceId, messages } = parseChatRequest(parseJsonBody(e.body));

    return await handleChat(correlationId, userId, workspaceId, messages, writer);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      logger.warning('Rejected an unauthenticated chat request', { reason: err.message });
      writer.error('Your session has expired. Please sign in again.');
    } else if (isDomainError(err) && err.statusCode === 403) {
      // Not a member, or a member who may not see its filament.
      logger.warning('Rejected a chat request without access', { reason: err.message });
      writer.error("You don't have access to this workspace's filament.");
    } else if (isDomainError(err) && err.statusCode === 400) {
      // The reason names fields, never what was in them. The caller chooses the names of unknown
      // fields, so it can be any length.
      logger.warning('Rejected a malformed chat request', { reason: err.message.slice(0, 500) });
      writer.error(
        `Your question couldn't be sent. Keep it under ${CHAT_LIMITS.question.toLocaleString('en-US')} characters, or refresh the page to start a new chat.`,
      );
    } else {
      // The viewer only ever sees a generic message, so without this the
      // cause is lost entirely -- the invocation ends cleanly and CloudWatch
      // shows nothing but START/END.
      const error = err as { name?: string; message?: string; status?: number; stack?: string };
      logger.error('Chat request failed', {
        errorName: error?.name,
        errorMessage: error?.message,
        httpStatus: error?.status,
        stack: error?.stack,
      });
      writer.error('Something went wrong answering that.');
    }
    writer.done();
  } finally {
    stream.end();
  }
}
