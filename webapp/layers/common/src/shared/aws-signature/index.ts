import { createHash, createHmac } from 'crypto';

/**
 * Signs calls to AWS (Signature Version 4), for what has no SDK client in the
 * layer: AppSync Events, starting another function, and links to stored models.
 */

const ALGORITHM = 'AWS4-HMAC-SHA256';

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();
/** As AWS wants it: `encodeURIComponent` leaves a few more characters as they are. */
const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);

export interface Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

/** Lambda's own credentials: the function role's, renewed by Lambda. */
export const functionCredentials = (): Credentials => ({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? '',
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? '',
  sessionToken: process.env.AWS_SESSION_TOKEN,
});

/** What a signature is for: only this service, in this region, on this day. */
function scopeOf(service: string, region: string, now: Date) {
  const time = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = time.slice(0, 8);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const sign = (text: string, { secretAccessKey }: Credentials) =>
    hmac([day, region, service, 'aws4_request'].reduce<string | Buffer>(hmac, `AWS4${secretAccessKey}`), text).toString('hex');
  return { time, scope, sign };
}

/** The request as both sides write it down before signing it. */
function canonical(method: string, url: URL, headers: [name: string, value: string][], bodyHash: string): string {
  const query = [...url.searchParams]
    .map(([name, value]) => [encode(name), encode(value)])
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map((pair) => pair.join('='))
    .join('&');
  return [method, url.pathname, query, ...headers.map(([name, value]) => `${name}:${value}`), '', headers.map(([name]) => name).join(';'), bodyHash].join('\n');
}

export interface AwsRequest {
  method: string;
  url: string;
  /** With names in lower case. */
  headers?: Record<string, string>;
  body?: string;
  service: string;
  region: string;
}

/** The headers to send a request with, its own included. */
export function signedHeaders(
  { method, url, headers = {}, body = '', service, region }: AwsRequest,
  credentials: Credentials,
  now = new Date(),
): Record<string, string> {
  const { time, scope, sign } = scopeOf(service, region, now);
  const target = new URL(url);
  const all = Object.entries({
    ...headers,
    host: target.host,
    'x-amz-date': time,
    ...(service === 's3' ? { 'x-amz-content-sha256': sha256(body) } : {}),
    ...(credentials.sessionToken ? { 'x-amz-security-token': credentials.sessionToken } : {}),
  }).sort(([a], [b]) => (a < b ? -1 : 1));

  const signature = sign([ALGORITHM, time, scope, sha256(canonical(method, target, all, sha256(body)))].join('\n'), credentials);
  // fetch sets `host` itself.
  const sent = Object.fromEntries(all.filter(([name]) => name !== 'host'));
  const names = all.map(([name]) => name).join(';');
  return { ...sent, authorization: `${ALGORITHM} Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${names}, Signature=${signature}` };
}

/** A link that anyone who has it can read with, for `seconds`. */
export function signedLink(
  { url, seconds, service, region }: { url: string; seconds: number; service: string; region: string },
  credentials: Credentials,
  now = new Date(),
): string {
  const { time, scope, sign } = scopeOf(service, region, now);
  const link = new URL(url);
  const parameters = {
    'X-Amz-Algorithm': ALGORITHM,
    'X-Amz-Credential': `${credentials.accessKeyId}/${scope}`,
    'X-Amz-Date': time,
    'X-Amz-Expires': String(seconds),
    ...(credentials.sessionToken ? { 'X-Amz-Security-Token': credentials.sessionToken } : {}),
    'X-Amz-SignedHeaders': 'host',
  };
  for (const [name, value] of Object.entries(parameters)) link.searchParams.set(name, value);
  const request = canonical('GET', link, [['host', link.host]], 'UNSIGNED-PAYLOAD');
  link.searchParams.set('X-Amz-Signature', sign([ALGORITHM, time, scope, sha256(request)].join('\n'), credentials));
  return link.toString();
}

/** The fields of a form that uploads one file to S3, which must have exactly `bytes` bytes. */
export function signedForm(
  { bucket, key, contentType, bytes, seconds, region }: { bucket: string; key: string; contentType: string; bytes: number; seconds: number; region: string },
  credentials: Credentials,
  now = new Date(),
): Record<string, string> {
  const { time, scope, sign } = scopeOf('s3', region, now);
  const fields = {
    key,
    'Content-Type': contentType,
    'X-Amz-Algorithm': ALGORITHM,
    'X-Amz-Credential': `${credentials.accessKeyId}/${scope}`,
    'X-Amz-Date': time,
    ...(credentials.sessionToken ? { 'X-Amz-Security-Token': credentials.sessionToken } : {}),
  };
  const policy = Buffer.from(
    JSON.stringify({
      expiration: new Date(now.getTime() + seconds * 1000).toISOString(),
      conditions: [{ bucket }, ['content-length-range', bytes, bytes], ...Object.entries(fields).map(([name, value]) => ({ [name]: value }))],
    }),
  ).toString('base64');
  return { ...fields, Policy: policy, 'X-Amz-Signature': sign(policy, credentials) };
}
