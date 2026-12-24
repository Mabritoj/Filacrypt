import { randomUUID } from 'crypto';
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';
import { httpError } from 'domain-errors';

interface EventWithPathParameters {
  pathParameters?: Record<string, string | undefined>;
}

/** A path parameter. Throws when it's missing, rather than let "undefined" into a DynamoDB key. */
export function getPathParam(event: EventWithPathParameters, name: string): string {
  const value = event.pathParameters?.[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing required path parameter: ${name}`);
  }
  return value;
}

/** The signed-in user's ID, from the JWT authorizer's `sub` claim. */
export function getUserId(event: APIGatewayProxyEventV2WithJWTAuthorizer): string {
  const sub = event.requestContext.authorizer.jwt.claims.sub;
  if (typeof sub !== 'string' || sub.length === 0) {
    throw new Error('Missing sub claim on authorizer JWT');
  }
  return sub;
}

/**
 * A request body as an object; an absent body is `{}`. Malformed JSON, and
 * JSON that isn't an object (`null`, a string, a number, an array), are a 400
 * -- every route reads fields off the body, so anything else would crash.
 */
export function parseJsonBody(body: string | undefined): Record<string, unknown> {
  if (!body) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw httpError(400, 'VALIDATION_ERROR', 'Request body must be valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw httpError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

/** Any event that may carry API Gateway's (or a Function URL's) request context. */
interface EventWithRequestContext {
  requestContext?: { requestId?: string };
  /** Present on API events, and deliberately not read (see correlationIdFor). */
  headers?: Record<string, string | undefined>;
}

/**
 * The correlation ID for this request: API Gateway's request ID. API Gateway
 * assigns it once per inbound call and gives the same value to the Lambda
 * authorizer and the integration, so both log under one ID, and it returns it
 * to the caller as `apigw-requestid`. An incoming `x-correlation-id` header is
 * deliberately ignored: the backend owns the ID. A new UUID only when there is
 * no request ID (Cognito triggers, hand-built test events).
 */
export function correlationIdFor(event: EventWithRequestContext): string {
  return event.requestContext?.requestId || randomUUID();
}
