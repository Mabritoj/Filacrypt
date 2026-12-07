import type { WorkspaceEvent, Response } from '../types.js';

interface EventOptions {
  pathParameters?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
  role?: string;
  userId?: string;
  headers?: Record<string, string>;
  /** API Gateway's request ID (the correlation ID); omitted, the handler generates one. */
  requestId?: string;
}

/** An HTTP API v2 event as PermissionAuthorizer hands it to the workspace function. */
export function workspaceEvent(method: string, rawPath: string, options: EventOptions = {}): WorkspaceEvent {
  const { pathParameters, body, rawBody, role = 'owner', userId = 'user-1', headers = {}, requestId } = options;
  return {
    rawPath,
    headers,
    pathParameters,
    requestContext: { http: { method }, authorizer: { lambda: { userId, role } }, ...(requestId ? { requestId } : {}) },
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
  } as unknown as WorkspaceEvent;
}

export function jsonBody(result: Response): any { // eslint-disable-line @typescript-eslint/no-explicit-any -- test helper over arbitrary response bodies
  return JSON.parse(result.body as string);
}

export const conditionalCheckFailed = () =>
  Object.assign(new Error('conditional check failed'), { name: 'ConditionalCheckFailedException' });
