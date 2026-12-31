import { randomUUID } from 'crypto';
import { runWithCorrelationId, traceRequest } from 'logger';
import { handleRemoveModels } from './orchestrators/handleRemoveModels.js';
import { logger } from './util/logger.js';

/**
 * Entry point for clearing up after a deleted workspace. The identity function
 * starts it and doesn't wait. An error is logged and re-thrown, which makes
 * Lambda try it again.
 */
export const handler = (event: unknown): Promise<void> => {
  // Not an API call, so there's no request ID: each run gets a new one.
  const correlationId = randomUUID();
  return runWithCorrelationId(correlationId, () => traceRequest(logger, {}, () => run(event)));
};

async function run(event: unknown): Promise<void> {
  try {
    await handleRemoveModels(event);
  } catch (err) {
    logger.error('Model cleanup failed', { errorName: (err as Error)?.name, errorMessage: (err as Error)?.message });
    throw err;
  }
}
