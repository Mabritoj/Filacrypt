jest.mock('aws-jwt-verify');

import { verifyBearerToken, UnauthorizedError } from './index.js';
import { CognitoJwtVerifier } from 'aws-jwt-verify';

const mockCognitoJwtVerifier = CognitoJwtVerifier as jest.Mocked<typeof CognitoJwtVerifier>;

describe('verifyBearerToken', () => {
  const mockVerify = jest.fn();

  beforeAll(() => {
    process.env.COGNITO_USER_POOL_ID = 'us-east-1_test';
    process.env.COGNITO_CLIENT_ID = 'test-client';
    mockCognitoJwtVerifier.create = jest.fn(() => ({ verify: mockVerify })) as any;
  });

  beforeEach(() => jest.clearAllMocks());

  test('returns the sub for a valid token', async () => {
    mockVerify.mockResolvedValue({ sub: 'user-1' });

    await expect(verifyBearerToken('Bearer good.token.here')).resolves.toBe('user-1');
    expect(mockVerify).toHaveBeenCalledWith('good.token.here');
  });

  test('rejects a missing header', async () => {
    await expect(verifyBearerToken(undefined)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(mockVerify).not.toHaveBeenCalled();
  });

  test('rejects a header without the Bearer prefix', async () => {
    await expect(verifyBearerToken('good.token.here')).rejects.toBeInstanceOf(UnauthorizedError);
  });

  test('rejects a token the verifier refuses', async () => {
    mockVerify.mockRejectedValue(new Error('expired'));

    await expect(verifyBearerToken('Bearer bad.token')).rejects.toBeInstanceOf(UnauthorizedError);
  });

  test('rejects a token with no sub claim', async () => {
    mockVerify.mockResolvedValue({ email: 'a@b.com' });

    await expect(verifyBearerToken('Bearer no.sub')).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
