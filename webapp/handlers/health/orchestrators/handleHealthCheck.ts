import { success, type Response } from 'http-response';
import { logger } from '../util/logger.js';
import { traceAsync } from 'logger';

/**
 * GET /health (public)
 *
 * Liveness only: answers 200 {"status":"ok"} whenever the function runs. It
 * checks no dependency.
 */
export const handleHealthCheck = traceAsync(logger, 'orchestrator', 'handleHealthCheck', async (correlationId: string): Promise<Response> => {
  logger.info('Health check OK');
  return success(200, { status: 'ok' }, correlationId);
});
