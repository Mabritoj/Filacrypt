import type { APIGatewayProxyEventV2WithLambdaAuthorizer } from 'aws-lambda';

/** What PermissionAuthorizer puts in `requestContext.authorizer.lambda`. */
export interface WorkspaceAuthorizerContext {
  userId: string;
  role: string;
}

export type WorkspaceEvent = APIGatewayProxyEventV2WithLambdaAuthorizer<WorkspaceAuthorizerContext>;

export type { Response } from 'http-response';

/** The authenticated caller, as the authorizer resolved them for this workspace. */
export type Caller = WorkspaceAuthorizerContext;
