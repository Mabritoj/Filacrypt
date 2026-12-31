import type { APIGatewayProxyEventV2WithLambdaAuthorizer } from 'aws-lambda';

/** A person, as PermissionAuthorizer resolved them for this workspace. No connection gets this far. */
export interface Caller {
  userId: string;
  role: string;
}

export type ProjectsEvent = APIGatewayProxyEventV2WithLambdaAuthorizer<Caller>;

export type { Response } from 'http-response';
