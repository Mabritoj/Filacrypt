import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { correlationIdFor } from 'event-utils';
import { correlationHeaders, requestError, statusSummary } from 'http-response';
import { runWithCorrelationId, traceRequest } from 'logger';
import { handleHealthCheck } from './orchestrators/handleHealthCheck.js';
import { logger } from './util/logger.js';

/**
 * Web layer for GET /health: one correlation ID per call (API Gateway's
 * request ID), one call, and one catch that turns an unexpected error into a
 * generic 500. Every response carries the X-Correlation-Id header.
 */
export const handler = (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
  const correlationId = correlationIdFor(event);
  const request = { method: event.requestContext?.http?.method, path: event.rawPath };
  return runWithCorrelationId(correlationId, () =>
    traceRequest(logger, request, () => respond(correlationId), statusSummary),
  );
};

async function respond(correlationId: string): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const result = await handleHealthCheck(correlationId);
    return { ...result, headers: { ...result.headers, ...correlationHeaders(correlationId) } };
  } catch (err) {
    logger.error('Health check failed', { error: (err as Error)?.message });
    return requestError(500, 'INTERNAL_ERROR', 'Health check failed', correlationId);
  }
}
