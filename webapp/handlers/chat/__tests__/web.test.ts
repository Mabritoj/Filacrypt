/**
 * The web layer: request parsing, token check, error mapping and the stream's
 * framing. Chat has a single entry point, so this stands in for routing.test.
 */
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import { verifyBearerToken, UnauthorizedError } from 'workspace-auth';
import { chatEvent, fakeResponseStream, memberItem, scriptedTurns, textTurn, MEMBER_KEY } from './helpers.js';

const mockStreamTurn = jest.fn();
jest.mock('assistant-model', () => ({
  getAssistantModel: () => ({ streamTurn: (...args: unknown[]) => mockStreamTurn(...args) }),
}));
jest.mock('workspace-auth', () => ({
  ...jest.requireActual('workspace-auth'),
  verifyBearerToken: jest.fn(),
}));

import { handler } from '../index.js';
import { logger } from '../util/logger.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const mockVerify = verifyBearerToken as jest.Mock;
const invoke = handler as unknown as (event: unknown, stream: unknown) => Promise<void>;

const SESSION_EXPIRED = { type: 'error', message: 'Your session has expired. Please sign in again.' };
const NO_ACCESS = { type: 'error', message: "You don't have access to this workspace's filament." };
const GENERIC = { type: 'error', message: 'Something went wrong answering that.' };
const DONE = { type: 'done' };

async function run(event: unknown) {
  const out = fakeResponseStream();
  await invoke(event, out.writable);
  return out;
}

beforeEach(() => {
  jest.restoreAllMocks();
  ddbMock.reset();
  mockStreamTurn.mockReset();
  mockStreamTurn.mockImplementation(scriptedTurns([textTurn('hello')]).streamTurn);
  mockVerify.mockReset();
  mockVerify.mockResolvedValue('user-1');
  ddbMock.on(GetCommand).resolves({});
  ddbMock.on(GetCommand, MEMBER_KEY).resolves({ Item: memberItem('owner') });
});

test('answers with text then done, and always ends the stream', async () => {
  const out = await run(chatEvent({ workspaceId: 'ws-1', messages: [{ role: 'user', content: 'hi' }] }));

  expect(out.events()).toEqual([{ type: 'text', delta: 'hello' }, DONE]);
  expect(out.stream.ended).toBe(true);
});

test("opens a 200 NDJSON stream carrying the Function URL's request ID as the correlation ID", async () => {
  const from = jest.spyOn(awslambda.HttpResponseStream, 'from');

  // A caller's x-correlation-id is ignored: the backend owns the ID.
  await run(chatEvent({ workspaceId: 'ws-1' }, { requestId: 'req-1', headers: { 'x-correlation-id': 'chosen-by-caller' } }));

  expect(from).toHaveBeenCalledWith(expect.anything(), {
    statusCode: 200,
    headers: { 'Content-Type': 'application/x-ndjson', 'X-Correlation-Id': 'req-1' },
  });
});

test('generates a correlation ID for an event with no request ID', async () => {
  const from = jest.spyOn(awslambda.HttpResponseStream, 'from');

  await run(chatEvent({ workspaceId: 'ws-1' }));

  const headers = from.mock.calls[0][1].headers as Record<string, string>;
  expect(headers['X-Correlation-Id']).toMatch(/^[0-9a-f-]{36}$/);
});

test('verifies the Authorization header, in either case', async () => {
  await run(chatEvent({ workspaceId: 'ws-1' }, { token: null, headers: { Authorization: 'Bearer upper' } }));
  await run(chatEvent({ workspaceId: 'ws-1' }, { token: 'Bearer lower' }));

  expect(mockVerify.mock.calls).toEqual([['Bearer upper'], ['Bearer lower']]);
});

test('passes an empty history when the body has no messages', async () => {
  await run(chatEvent({ workspaceId: 'ws-1' }));

  expect(mockStreamTurn.mock.calls[0][0].messages).toEqual([]);
});

describe('failures are reported in-band, then done', () => {
  test('a rejected token asks the user to sign in again, without reading DynamoDB or calling the model', async () => {
    mockVerify.mockRejectedValue(new UnauthorizedError('Invalid token'));
    const warning = jest.spyOn(logger, 'warning');

    const out = await run(chatEvent({ workspaceId: 'ws-1' }));

    expect(out.events()).toEqual([SESSION_EXPIRED, DONE]);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
    expect(mockStreamTurn).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith('Rejected an unauthenticated chat request', expect.objectContaining({ reason: 'Invalid token' }));
  });

  test('a non-member is told so', async () => {
    ddbMock.on(GetCommand, MEMBER_KEY).resolves({});

    const out = await run(chatEvent({ workspaceId: 'ws-1' }));

    expect(out.events()).toEqual([NO_ACCESS, DONE]);
    expect(mockStreamTurn).not.toHaveBeenCalled();
  });

  test('a member without filament:read gets the same non-member message', async () => {
    ddbMock.on(GetCommand, MEMBER_KEY).resolves({
      Item: memberItem('member', { create: true, read: false, update: true, delete: true }),
    });

    const out = await run(chatEvent({ workspaceId: 'ws-1' }));

    expect(out.events()).toEqual([NO_ACCESS, DONE]);
  });

  test('a missing workspaceId is a generic failure, checked before the token', async () => {
    const error = jest.spyOn(logger, 'error');

    const out = await run(chatEvent({ messages: [] }));

    expect(out.events()).toEqual([GENERIC, DONE]);
    expect(mockVerify).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('Chat request failed', expect.objectContaining({ errorMessage: 'workspaceId is required' }));
  });

  test.each(['{not json', 'null', ''])('a body of %j is a generic failure', async (body) => {
    const out = await run(chatEvent(body));

    expect(out.events()).toEqual([GENERIC, DONE]);
    expect(out.stream.ended).toBe(true);
  });

  test('a model failure is logged with its cause and shown generically', async () => {
    mockStreamTurn.mockRejectedValue(Object.assign(new Error('throttled'), { name: 'ThrottlingException', status: 429 }));
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    const out = await run(chatEvent({ workspaceId: 'ws-1' }, { requestId: 'req-2' }));

    expect(out.events()).toEqual([GENERIC, DONE]);
    const errorLine = logSpy.mock.calls.map(([line]) => JSON.parse(line as string)).find((line) => line.level === 'ERROR');
    expect(errorLine).toMatchObject({
      message: 'Chat request failed',
      correlationId: 'req-2',
      errorName: 'ThrottlingException',
      errorMessage: 'throttled',
      httpStatus: 429,
    });
  });

  test('text already streamed stays, and the error follows it', async () => {
    mockStreamTurn.mockImplementation(async (_request: unknown, onText: (d: string) => void) => {
      onText('Partial');
      throw new Error('stream dropped');
    });

    const out = await run(chatEvent({ workspaceId: 'ws-1' }));

    expect(out.events()).toEqual([{ type: 'text', delta: 'Partial' }, GENERIC, DONE]);
  });
});
