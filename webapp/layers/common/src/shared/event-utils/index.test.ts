import { correlationIdFor, getPathParam, getUserId } from './index.js';

describe('getPathParam', () => {
  test('returns the named path parameter when present', () => {
    const event = { pathParameters: { workspaceId: 'ws-1' } };
    expect(getPathParam(event, 'workspaceId')).toBe('ws-1');
  });

  test('throws when the path parameter is missing', () => {
    const event = { pathParameters: {} };
    expect(() => getPathParam(event, 'workspaceId')).toThrow(/workspaceId/);
  });

  test('throws when pathParameters itself is undefined', () => {
    const event = {};
    expect(() => getPathParam(event, 'workspaceId')).toThrow(/workspaceId/);
  });
});

describe('getUserId', () => {
  function jwtEvent(sub: unknown) {
    return {
      requestContext: { authorizer: { jwt: { claims: { sub } } } },
    } as unknown as Parameters<typeof getUserId>[0];
  }

  test('returns the JWT sub claim when present', () => {
    expect(getUserId(jwtEvent('user-123'))).toBe('user-123');
  });

  test('throws when the sub claim is missing', () => {
    expect(() => getUserId(jwtEvent(undefined))).toThrow(/sub/i);
  });
});

describe('correlationIdFor', () => {
  test("is API Gateway's request ID", () => {
    expect(correlationIdFor({ requestContext: { requestId: 'apigw-123' } })).toBe('apigw-123');
  });

  test('ignores an incoming x-correlation-id: the backend owns the ID', () => {
    // Real events carry headers too; the helper only ever reads the request ID.
    const withRequestId = { headers: { 'x-correlation-id': 'chosen-by-caller' }, requestContext: { requestId: 'apigw-123' } };
    const withoutRequestId = { headers: { 'x-correlation-id': 'chosen-by-caller' } };

    expect(correlationIdFor(withRequestId)).toBe('apigw-123');
    expect(correlationIdFor(withoutRequestId)).not.toBe('chosen-by-caller');
  });

  test.each([
    ['no requestContext', {}],
    ['no requestId', { requestContext: {} }],
    ['an empty requestId', { requestContext: { requestId: '' } }],
  ])('falls back to a new UUID with %s', (_case, event) => {
    const first = correlationIdFor(event);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(correlationIdFor(event)).not.toBe(first);
  });
});
