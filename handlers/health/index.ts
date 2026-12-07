import { randomUUID } from 'crypto';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { handleHealthCheck } from './orchestrators/handleHealthCheck.js';
import { logger } from './util/logger.js';

/**
 * Web layer for GET /health: correlation ID, one call, and one catch that
 * turns an unexpected error into a generic 500. Every response carries the
 * X-Correlation-Id header.
 */
export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
  const correlationId = event.headers?.['x-correlation-id'] || randomUUID();

  let result: APIGatewayProxyStructuredResultV2;
  try {
    result = await handleHealthCheck(correlationId);
  } catch (err) {
    logger.error('Health check failed', { correlationId, error: (err as Error)?.message });
    result = {
      statusCode: 500,
      body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Health check failed' } }),
    };
  }

  return { ...result, headers: { ...result.headers, 'X-Correlation-Id': correlationId } };
};
