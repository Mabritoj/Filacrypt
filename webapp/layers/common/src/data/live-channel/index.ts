import { createHash, createHmac } from 'crypto';
import { requireEnv } from 'env-config';
import { createLogger, traceAsync } from 'logger';

const logger = createLogger('live-channel');

/** A message that takes longer isn't worth holding up the request for. */
const TIMEOUT_MS = 2_000;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();

export interface Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

/**
 * The headers that sign a POST for AWS (Signature Version 4). AppSync Events
 * has no SDK client for sending, so this is the one call that is signed here.
 */
export function signedHeaders(
  { url, body, service, region }: { url: string; body: string; service: string; region: string },
  { accessKeyId, secretAccessKey, sessionToken }: Credentials,
  now = new Date(),
): Record<string, string> {
  const { host, pathname } = new URL(url);
  const time = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = time.slice(0, 8);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    host,
    'x-amz-date': time,
    ...(sessionToken ? { 'x-amz-security-token': sessionToken } : {}),
  };

  const names = Object.keys(headers).join(';');
  const canonical = ['POST', pathname, '', ...Object.entries(headers).map(([name, value]) => `${name}:${value}`), '', names, sha256(body)];
  const scope = `${day}/${region}/${service}/aws4_request`;
  const key = [day, region, service, 'aws4_request'].reduce<string | Buffer>(hmac, `AWS4${secretAccessKey}`);
  const signature = hmac(key, ['AWS4-HMAC-SHA256', time, scope, sha256(canonical.join('\n'))].join('\n')).toString('hex');

  // fetch sets `host` itself.
  const { host: _host, ...sent } = headers;
  return { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names}, Signature=${signature}` };
}

/** Lambda's own credentials: the function role's, renewed by Lambda. */
const functionCredentials = (): Credentials => ({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? '',
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? '',
  sessionToken: process.env.AWS_SESSION_TOKEN,
});

/** Sends a message to one person's open pages. Nobody hears it if they have none. */
export const sendToUser = traceAsync(logger, 'data', 'appsync.publish', async (userId: string, message: object): Promise<void> => {
  const url = requireEnv('EVENTS_URL');
  const body = JSON.stringify({ channel: `/users/${userId}`, events: [JSON.stringify(message)] });
  const headers = signedHeaders({ url, body, service: 'appsync', region: requireEnv('AWS_REGION') }, functionCredentials());

  const response = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`AppSync answered ${response.status}`);
  const { failed = [] } = (await response.json()) as { failed?: { message?: string }[] };
  if (failed.length > 0) throw new Error(`AppSync refused the message: ${failed[0].message}`);
});
