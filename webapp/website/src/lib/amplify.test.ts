import { expect, it } from 'vitest';
import { Amplify } from 'aws-amplify';
import './amplify';

it('signs people in against the Cognito user pool this build was made for', () => {
  expect(Amplify.getConfig().Auth).toEqual({
    Cognito: expect.objectContaining({
      userPoolId: 'us-east-1_test',
      userPoolClientId: 'test-client',
    }),
  });
});
