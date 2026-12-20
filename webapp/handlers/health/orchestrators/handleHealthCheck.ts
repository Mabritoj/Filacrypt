import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { logger } from '../util/logger.js';
import { traceAsync } from 'logger';

/**
 * GET /health (public)
 *
 * Liveness only: answers 200 {"status":"ok"} whenever the function runs. It
 * checks no dependency.
 */
export const handleHealthCheck = traceAsync(logger, 'orchestrator', 'handleHealthCheck', async (correlationId: string): Promise<APIGatewayProxyStructuredResultV2> => {
  logger.info('Health check OK');
  return { statusCode: 200, body: JSON.stringify({ status: 'ok' }) };
});
