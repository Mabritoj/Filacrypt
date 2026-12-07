import { mockClient } from 'aws-sdk-client-mock';
import { CognitoIdentityProviderClient, AdminDeleteUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { deleteUser } from './index.js';

const cognitoMock = mockClient(CognitoIdentityProviderClient);

beforeEach(() => cognitoMock.reset());

// Order matters: the pool id is cached on first successful read, so the
// missing-variable case has to run before any successful delete.
test('loads without USER_POOL_ID and only requires it when a user is deleted', async () => {
  const saved = process.env.USER_POOL_ID;
  delete process.env.USER_POOL_ID;
  try {
    await expect(deleteUser('user-1')).rejects.toThrow('Missing required environment variable: USER_POOL_ID');
    expect(cognitoMock.commandCalls(AdminDeleteUserCommand)).toHaveLength(0);
  } finally {
    process.env.USER_POOL_ID = saved;
  }
});

test('deletes the user from the configured pool', async () => {
  cognitoMock.on(AdminDeleteUserCommand).resolves({});

  await deleteUser('user-1');

  expect(cognitoMock.commandCalls(AdminDeleteUserCommand)[0].args[0].input).toEqual({
    UserPoolId: 'test-user-pool',
    Username: 'user-1',
  });
});
