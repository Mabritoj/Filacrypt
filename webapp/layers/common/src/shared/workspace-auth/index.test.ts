/**
 * Checks real, signed tokens with the real verifier. Only the download of
 * Cognito's public keys is replaced: it gets the key these tests sign with.
 */
import { createSign, generateKeyPairSync, type KeyObject } from 'crypto';

const ISSUER = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_test';
const cognito = generateKeyPairSync('rsa', { modulusLength: 2048 });
const mockKeys = { keys: [{ ...cognito.publicKey.export({ format: 'jwk' }), kid: 'key-1', alg: 'RS256', use: 'sig' }] };

jest.mock('aws-jwt-verify', () => {
  const { CognitoJwtVerifier } = jest.requireActual('aws-jwt-verify');
  return {
    CognitoJwtVerifier: {
      create: (options: unknown) => {
        const verifier = CognitoJwtVerifier.create(options);
        verifier.cacheJwks(mockKeys);
        return verifier;
      },
    },
  };
});

import { verifyBearerToken, UnauthorizedError } from './index.js';

const now = Math.floor(Date.now() / 1000);
const ID_TOKEN = { sub: 'user-1', iss: ISSUER, aud: 'test-client', token_use: 'id', iat: now, exp: now + 3600 };

function sign(claims: Record<string, unknown>, privateKey: KeyObject = cognito.privateKey): string {
  const encode = (part: unknown) => Buffer.from(JSON.stringify(part)).toString('base64url');
  const content = `${encode({ alg: 'RS256', kid: 'key-1' })}.${encode(claims)}`;
  return `Bearer ${content}.${createSign('RSA-SHA256').update(content).sign(privateKey, 'base64url')}`;
}

test("returns the user's ID for a valid ID token", async () => {
  await expect(verifyBearerToken(sign(ID_TOKEN))).resolves.toBe('user-1');
});

const { sub: _sub, ...WITHOUT_USER } = ID_TOKEN;
const { aud: _aud, ...WITHOUT_AUDIENCE } = ID_TOKEN;
const [header, , signature] = sign(ID_TOKEN).split('.');
const someoneElse = Buffer.from(JSON.stringify({ ...ID_TOKEN, sub: 'user-2' })).toString('base64url');

test.each([
  ['no header', undefined],
  ['a token without "Bearer"', sign(ID_TOKEN).slice('Bearer '.length)],
  ['something that is not a token', 'Bearer not.a.token'],
  ['an expired token', sign({ ...ID_TOKEN, exp: now - 60 })],
  ["another app's token", sign({ ...ID_TOKEN, aud: 'another-app' })],
  ["another user pool's token", sign({ ...ID_TOKEN, iss: `${ISSUER}2` })],
  ['an access token, which does not prove who someone is', sign({ ...WITHOUT_AUDIENCE, token_use: 'access', client_id: 'test-client' })],
  ['a token signed by someone else', sign(ID_TOKEN, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey)],
  ['a real token edited to name another user', `${header}.${someoneElse}.${signature}`],
  ['a token that names no user', sign(WITHOUT_USER)],
])('refuses %s', async (_what, authorization) => {
  await expect(verifyBearerToken(authorization)).rejects.toBeInstanceOf(UnauthorizedError);
});
