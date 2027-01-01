import { functionCredentials, signedForm, signedHeaders, signedLink } from 'aws-signature';
import { requireEnv } from 'env-config';
import { createLogger, traceAsync } from 'logger';

const logger = createLogger('model-store');

const CONTENT_TYPE = 'model/3mf';
/** Long enough to start a transfer, also on a slow phone. One that has started may take longer. */
const UPLOAD_SECONDS = 15 * 60;
const DOWNLOAD_SECONDS = 5 * 60;
const TIMEOUT_MS = 20_000;
const DELETES_AT_ONCE = 10;

/** What a browser needs to upload one file straight to the bucket: a form with these fields, and the file last. */
export interface UploadForm {
  url: string;
  fields: Record<string, string>;
}

function place() {
  const region = requireEnv('AWS_REGION');
  const bucket = requireEnv('MODELS_BUCKET');
  return { region, bucket, origin: `https://${bucket}.s3.${region}.amazonaws.com` };
}
const pathOf = (key: string) => `/${key.split('/').map(encodeURIComponent).join('/')}`;

async function call(method: string, path: string, headers: Record<string, string> = {}): Promise<Response> {
  const { region, origin } = place();
  const url = origin + path;
  return fetch(url, {
    method,
    headers: signedHeaders({ method, url, headers, service: 's3', region }, functionCredentials()),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function mustWork(response: Response): Promise<Response> {
  if (!response.ok) throw new Error(`S3 answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response;
}

export const uploadForm = traceAsync(logger, 'data', 's3.uploadForm', async (key: string, bytes: number): Promise<UploadForm> => {
  const { region, bucket, origin } = place();
  return { url: origin, fields: signedForm({ bucket, key, contentType: CONTENT_TYPE, bytes, seconds: UPLOAD_SECONDS, region }, functionCredentials()) };
});

/** A link to download one file. A browser saves it and never opens it as a page. */
export const downloadLink = traceAsync(logger, 'data', 's3.downloadLink', async (key: string): Promise<string> => {
  const { region, origin } = place();
  const url = new URL(origin + pathOf(key));
  url.searchParams.set('response-content-disposition', 'attachment');
  url.searchParams.set('response-content-type', CONTENT_TYPE);
  return signedLink({ url: url.toString(), seconds: DOWNLOAD_SECONDS, service: 's3', region }, functionCredentials());
});

/** Moves a file and says how large it is, or returns null when it isn't there. */
export const move = traceAsync(logger, 'data', 's3.move', async (from: string, to: string): Promise<number | null> => {
  const found = await call('HEAD', pathOf(from));
  // S3 only says that a file is missing to who may list the bucket. This function may not.
  if (found.status === 404 || found.status === 403) {
    logger.warning('No file to move', { key: from, status: found.status });
    return null;
  }
  await mustWork(found);
  const { bucket } = place();
  const copied = await mustWork(await call('PUT', pathOf(to), {
    'x-amz-copy-source': `/${bucket}${pathOf(from)}`,
    // Only the file that was measured: another upload may take its place meanwhile.
    'x-amz-copy-source-if-match': found.headers.get('etag') ?? '',
  }));
  // A copy that fails halfway still answers 200, with the error inside.
  const answer = await copied.text();
  if (!answer.includes('<CopyObjectResult')) throw new Error(`S3 didn't copy the file: ${answer.slice(0, 300)}`);
  // It's in its place now. What stays behind is only in the way until S3 clears it up.
  await deleteAll([from]).catch((err: Error) => logger.warning('Moved a file, but the first one is still there', { key: from, error: err.message }));
  return Number(found.headers.get('content-length'));
});

async function deleteAll(keys: string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += DELETES_AT_ONCE) {
    await Promise.all(keys.slice(i, i + DELETES_AT_ONCE).map(async (key) => mustWork(await call('DELETE', pathOf(key)))));
  }
}

/** Deletes files. One that is gone already is fine. */
export const remove = traceAsync(logger, 'data', 's3.remove', deleteAll);

/** Deletes everything whose key starts with `prefix`, and says how many files that were. */
export const removeFolder = traceAsync(logger, 'data', 's3.removeFolder', async (prefix: string): Promise<number> => {
  let removed = 0;
  // The first page each time: what was on it is gone the next time.
  for (;;) {
    const listed = await mustWork(await call('GET', `/?list-type=2&prefix=${encodeURIComponent(prefix)}`));
    const keys = [...(await listed.text()).matchAll(/<Key>([^<]+)<\/Key>/g)].map((match) => match[1]);
    if (keys.length === 0) return removed;
    await deleteAll(keys);
    removed += keys.length;
  }
});
