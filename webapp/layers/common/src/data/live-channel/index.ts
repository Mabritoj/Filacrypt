import { functionCredentials, signedHeaders } from 'aws-signature';
import { requireEnv } from 'env-config';
import { createLogger, traceAsync } from 'logger';

const logger = createLogger('live-channel');

/** A message that takes longer isn't worth holding up the request for. */
const TIMEOUT_MS = 2_000;

/** Sends a message to one person's open pages. Nobody hears it if they have none. */
export const sendToUser = traceAsync(logger, 'data', 'appsync.publish', async (userId: string, message: object): Promise<void> => {
  const url = requireEnv('EVENTS_URL');
  const body = JSON.stringify({ channel: `/users/${userId}`, events: [JSON.stringify(message)] });
  const headers = signedHeaders(
    { method: 'POST', url, headers: { 'content-type': 'application/json' }, body, service: 'appsync', region: requireEnv('AWS_REGION') },
    functionCredentials(),
  );

  const response = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`AppSync answered ${response.status}`);
  const { failed = [] } = (await response.json()) as { failed?: { message?: string }[] };
  if (failed.length > 0) throw new Error(`AppSync refused the message: ${failed[0].message}`);
});
