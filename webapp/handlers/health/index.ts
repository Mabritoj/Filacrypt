import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { correlationIdFor } from 'event-utils';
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

/** "Request completed" records the status; a 5xx is an error outcome. */
const statusSummary = (response: { statusCode?: number }) => ({
  status: response.statusCode,
  ...((response.statusCode ?? 200) >= 500 ? { outcome: 'error' } : {}),
});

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
