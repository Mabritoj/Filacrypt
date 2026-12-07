import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { correlationIdFor } from 'event-utils';
import { runWithCorrelationId } from 'logger';
import { handleHealthCheck } from './orchestrators/handleHealthCheck.js';
import { logger } from './util/logger.js';

/**
 * Web layer for GET /health: one correlation ID per call (API Gateway's
 * request ID), one call, and one catch that turns an unexpected error into a
 * generic 500. Every response carries the X-Correlation-Id header.
 */
export const handler = (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
  const correlationId = correlationIdFor(event);
  return runWithCorrelationId(correlationId, () => respond(correlationId));
};

async function respond(correlationId: string): Promise<APIGatewayProxyStructuredResultV2> {
  let result: APIGatewayProxyStructuredResultV2;
  try {
    result = await handleHealthCheck(correlationId);
  } catch (err) {
    logger.error('Health check failed', { error: (err as Error)?.message });
    result = {
      statusCode: 500,
      body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Health check failed' } }),
    };
  }

  return { ...result, headers: { ...result.headers, 'X-Correlation-Id': correlationId } };
}
