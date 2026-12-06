import { httpError, isDomainError, statusCodeFor, errorCodeFor, clientMessageFor } from './index.js';

test('httpError builds a domain error carrying status, code and message', () => {
  const err = httpError(409, 'ALREADY_MEMBER', 'Already a member');

  expect(err).toBeInstanceOf(Error);
  expect(isDomainError(err)).toBe(true);
  expect(statusCodeFor(err)).toBe(409);
  expect(errorCodeFor(err)).toBe('ALREADY_MEMBER');
  expect(clientMessageFor(err)).toBe('Already a member');
});

test('unexpected errors fall back and never expose their message', () => {
  const err = new Error('ResourceNotFoundException: table prod-secret');

  expect(isDomainError(err)).toBe(false);
  expect(statusCodeFor(err)).toBe(500);
  expect(errorCodeFor(err)).toBe('INTERNAL_ERROR');
  expect(clientMessageFor(err)).toBe('Internal server error');
  expect(clientMessageFor(err, 'Failed to list spools')).toBe('Failed to list spools');
});

test('non-Error values are treated as unexpected', () => {
  expect(isDomainError(null)).toBe(false);
  expect(isDomainError('boom')).toBe(false);
  expect(statusCodeFor(undefined, 502)).toBe(502);
});
