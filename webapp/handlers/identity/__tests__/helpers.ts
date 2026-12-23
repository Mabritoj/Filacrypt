import type { IdentityEvent, Response } from '../types.js';

interface EventOptions {
  body?: unknown;
  rawBody?: string;
  userId?: string;
  email?: string;
  headers?: Record<string, string>;
  /** API Gateway's request ID (the correlation ID); omitted, the handler generates one. */
  requestId?: string;
}

/** An HTTP API v2 event as the Cognito JWT authorizer hands it to the identity function. */
export function identityEvent(method: string, rawPath: string, options: EventOptions = {}): IdentityEvent {
  const { body, rawBody, userId = 'user-1', email = 'jonathan@example.com', headers = {}, requestId } = options;
  return {
    rawPath,
    headers,
    requestContext: {
      http: { method },
      authorizer: { jwt: { claims: { sub: userId, email, email_verified: 'true' }, scopes: null } },
      ...(requestId ? { requestId } : {}),
    },
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
  } as unknown as IdentityEvent;
}

export function jsonBody(result: Response): any { // eslint-disable-line @typescript-eslint/no-explicit-any -- test helper over arbitrary response bodies
  return JSON.parse(result.body as string);
}

export const PREFERENCES = { weightUnit: 'g', temperatureUnit: 'C', lengthUnit: 'm', currency: 'USD', theme: 'dark', defaultEntryMode: 'nfc', materialOrder: [] as string[] };

/** A stored USER# profile item. */
export const profileItem = (userId = 'user-1', overrides: Record<string, unknown> = {}) => ({
  PK: `USER#${userId}`,
  SK: 'PROFILE',
  type: 'USER',
  id: userId,
  name: 'Jonathan',
  username: 'jmabrito',
  email: 'jonathan@example.com',
  emailVerified: true,
  GSI2PK: 'EMAIL#jonathan@example.com',
  GSI2SK: 'PROFILE',
  preferences: PREFERENCES,
  createdAt: '2026-07-11T00:00:00.000Z',
  ...overrides,
});

/** The API shape of `profileItem()`. */
export const userJson = (userId = 'user-1') => ({
  id: userId,
  name: 'Jonathan',
  username: 'jmabrito',
  email: 'jonathan@example.com',
  emailVerified: true,
  preferences: PREFERENCES,
  createdAt: '2026-07-11T00:00:00.000Z',
});

/** Query matchers, by the index / key condition each read uses. */
export const MEMBERSHIPS_BY_USER = { IndexName: 'GSI1' };
export const MEMBERS_OF_WORKSPACE = { KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)' };

/**
 * Records when mocked DynamoDB calls start and finish, to prove which ones
 * overlap. `slow` calls take a few ms, so a call that starts before a slow one
 * finishes really did run in parallel with it.
 */
export function callTimeline() {
  const events: string[] = [];
  const timed = (name: string, result: () => unknown, slow = false) => async () => {
    events.push(`${name}:start`);
    if (slow) await new Promise((resolve) => setTimeout(resolve, 5));
    events.push(`${name}:end`);
    return result();
  };
  /** How many calls named `name` had started before the first call named `before` ended. */
  const startedBefore = (name: string, before: string) =>
    events.slice(0, events.indexOf(`${before}:end`)).filter((event) => event === `${name}:start`).length;
  return { events, timed, startedBefore };
}
