import type { APIGatewayProxyEventV2WithLambdaAuthorizer } from 'aws-lambda';

/** A person, as PermissionAuthorizer resolved them for this workspace. */
export interface Caller {
  userId: string;
  role: string;
}

/** A connection of this workspace, such as a Prusa Connect plugin. Only a few routes accept one. */
export interface ConnectionCaller {
  connectionId: string;
  connectionName: string;
}

/** What PermissionAuthorizer puts in `requestContext.authorizer.lambda`. */
export type AnyCaller = Caller | ConnectionCaller;

export type WorkspaceEvent = APIGatewayProxyEventV2WithLambdaAuthorizer<AnyCaller>;

export type { Response } from 'http-response';
