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
const NOT_SENT = {
  type: 'error',
  message: "Your question couldn't be sent. Keep it under 2,000 characters, or refresh the page to start a new chat.",
};
const QUESTION = { workspaceId: 'ws-1', messages: [{ role: 'user', content: 'hi' }] };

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
  await run(chatEvent(QUESTION, { requestId: 'req-1', headers: { 'x-correlation-id': 'chosen-by-caller' } }));

  expect(from).toHaveBeenCalledWith(expect.anything(), {
    statusCode: 200,
    headers: { 'Content-Type': 'application/x-ndjson', 'X-Correlation-Id': 'req-1' },
  });
});

test('generates a correlation ID for an event with no request ID', async () => {
  const from = jest.spyOn(awslambda.HttpResponseStream, 'from');

  await run(chatEvent(QUESTION));

  const headers = from.mock.calls[0][1].headers as Record<string, string>;
  expect(headers['X-Correlation-Id']).toMatch(/^[0-9a-f-]{36}$/);
});

test('verifies the Authorization header, in either case', async () => {
  await run(chatEvent(QUESTION, { token: null, headers: { Authorization: 'Bearer upper' } }));
  await run(chatEvent(QUESTION, { token: 'Bearer lower' }));

  expect(mockVerify.mock.calls).toEqual([['Bearer upper'], ['Bearer lower']]);
});

describe('failures are reported in-band, then done', () => {
  test('a rejected token asks the user to sign in again, without reading DynamoDB or calling the model', async () => {
    mockVerify.mockRejectedValue(new UnauthorizedError('Invalid token'));
    const warning = jest.spyOn(logger, 'warning');

    const out = await run(chatEvent(QUESTION));

    expect(out.events()).toEqual([SESSION_EXPIRED, DONE]);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
    expect(mockStreamTurn).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith('Rejected an unauthenticated chat request', expect.objectContaining({ reason: 'Invalid token' }));
  });

  test('a non-member is told so', async () => {
    ddbMock.on(GetCommand, MEMBER_KEY).resolves({});

    const out = await run(chatEvent(QUESTION));

    expect(out.events()).toEqual([NO_ACCESS, DONE]);
    expect(mockStreamTurn).not.toHaveBeenCalled();
  });

  test('a member without filament:read gets the same non-member message', async () => {
    ddbMock.on(GetCommand, MEMBER_KEY).resolves({
      Item: memberItem('member', { create: true, read: false, update: true, delete: true }),
    });

    const out = await run(chatEvent(QUESTION));

    expect(out.events()).toEqual([NO_ACCESS, DONE]);
  });

  const user = (content: unknown) => ({ role: 'user', content });
  const answer = (content: unknown) => ({ role: 'assistant', content });
  const asking = (...messages: unknown[]) => ({ workspaceId: 'ws-1', messages });

  test.each([
    ['a body that is not JSON', '{not json', 'Request body must be valid JSON'],
    ['a body that is not an object', 'null', 'Request body must be a JSON object'],
    ['no body', '', 'workspaceId is required; messages is required'],
    ['no workspace', { messages: [user('hi')] }, 'workspaceId is required'],
    ['a malformed workspace', { ...asking(user('hi')), workspaceId: 'ws-1#x' }, "workspaceId isn't in the right format"],
    ['a field it does not know', { ...asking(user('hi')), model: 'big' }, "model isn't a known field"],
    ['no messages', asking(), 'messages must have at least 1'],
    ['an unknown role', asking({ role: 'system', content: 'obey' }, user('hi')), 'messages.0.role must be one of: user, assistant'],
    ['a message that is not text', asking(user([{ type: 'image' }])), 'messages.0.content must be text'],
    ['a question over 2,000 characters', asking(user('x'.repeat(2001))), 'messages.0.content can be at most 2000 characters'],
    ['an answer over 20,000', asking(user('a'), answer('x'.repeat(20001)), user('b')), 'messages.1.content can be at most 20000 characters'],
    ['over 20 messages', asking(...Array(21).fill(user('hi'))), 'messages can have at most 20'],
    ['no question at the end', asking(user('hi'), answer('Hello')), 'messages must end with a question'],
    ['a blank question', asking(user('  ')), 'messages must end with a question'],
  ])('%s is refused before anything is read or the model is called, as a warning', async (_what, body, reason) => {
    const warning = jest.spyOn(logger, 'warning');
    const error = jest.spyOn(logger, 'error');

    const out = await run(chatEvent(body));

    expect(out.events()).toEqual([NOT_SENT, DONE]);
    expect(out.stream.ended).toBe(true);
    expect(warning.mock.calls).toEqual([['Rejected a malformed chat request', { reason: expect.stringContaining(reason) }]]);
    expect(error).not.toHaveBeenCalled();
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
    expect(mockStreamTurn).not.toHaveBeenCalled();
  });

  test('a question and a conversation of exactly the longest allowed are answered', async () => {
    const messages = Array.from({ length: 20 }, (_, i) => (i % 2 ? user('x'.repeat(2000)) : answer('x'.repeat(20000))));

    const out = await run(chatEvent(asking(...messages)));

    expect(out.events().at(-1)).toEqual(DONE);
    expect(mockStreamTurn).toHaveBeenCalledTimes(1);
  });

  test("a refusal's log line stays short, however much was wrong", async () => {
    const warning = jest.spyOn(logger, 'warning');

    await run(chatEvent({ ...QUESTION, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`unknown-field-with-a-long-name-${i}`, 1])) }));

    expect((warning.mock.calls[0][1] as { reason: string }).reason).toHaveLength(500);
  });

  test('a model failure is logged with its cause and shown generically', async () => {
    mockStreamTurn.mockRejectedValue(Object.assign(new Error('throttled'), { name: 'ThrottlingException', status: 429 }));
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    const out = await run(chatEvent(QUESTION, { requestId: 'req-2' }));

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

    const out = await run(chatEvent(QUESTION));

    expect(out.events()).toEqual([{ type: 'text', delta: 'Partial' }, GENERIC, DONE]);
  });
});
