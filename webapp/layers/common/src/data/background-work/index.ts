import { functionCredentials, signedHeaders } from 'aws-signature';
import { requireEnv } from 'env-config';
import { createLogger, traceAsync } from 'logger';

const logger = createLogger('background-work');

const TIMEOUT_MS = 5_000;

/**
 * Has the models of a deleted workspace removed, by a function that may do
 * nothing else. It answers once that is lined up; Lambda tries it again if it fails.
 */
export const startModelCleanup = traceAsync(logger, 'data', 'lambda.startModelCleanup', async (workspaceId: string): Promise<void> => {
  const region = requireEnv('AWS_REGION');
  const url = `https://lambda.${region}.amazonaws.com/2015-03-31/functions/${requireEnv('MODEL_CLEANUP_FUNCTION')}/invocations`;
  const body = JSON.stringify({ workspaceId });
  const headers = signedHeaders(
    { method: 'POST', url, headers: { 'content-type': 'application/json', 'x-amz-invocation-type': 'Event' }, body, service: 'lambda', region },
    functionCredentials(),
  );
  const response = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Lambda answered ${response.status}`);
});
