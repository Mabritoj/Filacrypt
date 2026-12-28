/** The REQUEST authorizer event fields this function reads (payload format 2.0). */
export interface AuthorizerEvent {
  routeKey: string;
  pathParameters?: Record<string, string | undefined>;
  headers?: Record<string, string | undefined>;
  /** `requestId` is the same one the integration serving this request sees. */
  requestContext?: { requestId?: string };
}

/** Passed to the workspace function as `requestContext.authorizer.lambda`. */
export type AuthorizerContext = { userId: string; role: string } | { connectionId: string; connectionName: string };

/** A simple response (EnableSimpleResponses: true). */
export type AuthorizerResult = { isAuthorized: true; context: AuthorizerContext } | { isAuthorized: false };

export const DENY: AuthorizerResult = { isAuthorized: false };
