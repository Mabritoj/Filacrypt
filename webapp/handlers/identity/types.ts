import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

/** Every identity route sits behind API Gateway's Cognito JWT authorizer. */
export type IdentityEvent = APIGatewayProxyEventV2WithJWTAuthorizer;

export type Response = APIGatewayProxyStructuredResultV2;

/** Who is signing up, from their verified ID token. */
export interface SignUpClaims {
  userId: string;
  email: string;
  emailVerified: boolean;
}
