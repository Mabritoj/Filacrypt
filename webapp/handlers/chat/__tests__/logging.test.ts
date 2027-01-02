/**
 * What a chat call leaves in CloudWatch: one line when it arrives, one per
 * tool the model calls, and one when it ends, all under the call's
 * correlation ID. Never the user's messages or the model's text.
 */
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { ModelTurn } from 'assistant-model';
import { chatEvent, fakeResponseStream, memberItem, scriptedTurns, spoolItem, textTurn, toolTurn, MEMBER_KEY } from './helpers.js';

const mockStreamTurn = jest.fn();
jest.mock('assistant-model', () => ({
  getAssistantModel: () => ({ streamTurn: (...args: unknown[]) => mockStreamTurn(...args) }),
}));
jest.mock('workspace-auth', () => ({
  ...jest.requireActual('workspace-auth'),
  verifyBearerToken: jest.fn().mockResolvedValue('user-1'),
}));

import { handler } from '../index.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const invoke = handler as unknown as (event: unknown, stream: unknown) => Promise<void>;

type Line = Record<string, unknown> & { message: string; level: string; correlationId?: string; phase?: string };
let allLines: () => Line[];
/** Chat's own lines: everything except the entry/finish trace lines every layer writes. */
const logLines = () => allLines().filter((line) => line.phase === undefined);

beforeEach(() => {
  jest.restoreAllMocks();
  ddbMock.reset();
  mockStreamTurn.mockReset();
  ddbMock.on(GetCommand).resolves({});
  ddbMock.on(GetCommand, MEMBER_KEY).resolves({ Item: memberItem('owner') });
  ddbMock.on(QueryCommand).resolves({ Items: [] });
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  allLines = () => logSpy.mock.calls.map(([line]) => JSON.parse(line as string));
});

async function chat(turns: ModelTurn[], messages: unknown[] = [{ role: 'user', content: 'what black PLA do I have?' }]) {
  mockStreamTurn.mockImplementation(scriptedTurns(turns).streamTurn);
  await invoke(chatEvent({ workspaceId: 'ws-1', messages }, { requestId: 'req-chat' }), fakeResponseStream().writable);
}

test('a plain answer logs its arrival and its end, under the call ID', async () => {
  await chat([textTurn('You have 3 spools.')], [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]);

  expect(allLines()[0]).toMatchObject({ message: 'Request started', service: 'chat-handler', correlationId: 'req-chat', layer: 'web' });
  expect(allLines().at(-1)).toMatchObject({ message: 'Request completed', correlationId: 'req-chat', outcome: 'ok' });
  expect(logLines()).toEqual([
    expect.objectContaining({
      level: 'INFO',
      message: 'Chat answered',
      correlationId: 'req-chat',
      workspaceId: 'ws-1',
      userId: 'user-1',
      historyMessages: 3,
      rounds: 1,
      toolCalls: 0,
    }),
  ]);
});

test('each tool call is one line: tool, its input, how many spools and projects it returned', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('s-1'), spoolItem('s-2')] });

  await chat([toolTurn(['search_spools', { colorFamily: 'black', materialType: 'PLA' }]), textTurn('Two.')]);

  expect(logLines().map((line) => line.message)).toEqual(['Chat tool called', 'Chat answered']);
  expect(logLines()[0]).toMatchObject({
    level: 'INFO',
    correlationId: 'req-chat',
    tool: 'search_spools',
    input: { colorFamily: 'black', materialType: 'PLA' },
    spools: 2,
    projects: 0,
    round: 1,
  });
  expect(logLines()[1]).toMatchObject({ rounds: 2, toolCalls: 1, cards: 0 });
});

test('a tool that reports an error to the model logs that error', async () => {
  await chat([toolTurn(['get_spool_details', { spoolId: 'nope' }], ['delete_everything', {}]), textTurn('Sorry.')]);

  const toolLines = logLines().filter((line) => line.message === 'Chat tool called');
  expect(toolLines).toEqual([
    expect.objectContaining({ tool: 'get_spool_details', spools: 0, error: 'Spool nope not found in this workspace.' }),
    expect.objectContaining({ tool: 'delete_everything', spools: 0, error: 'Unknown tool: delete_everything' }),
  ]);
});

test('hitting the round limit is a warning, not "answered"', async () => {
  await chat(Array.from({ length: 10 }, () => toolTurn(['get_workspace_summary', {}])));

  const last = logLines().at(-1)!;
  expect(last).toMatchObject({ level: 'WARN', message: 'Chat stopped at the tool-round limit', correlationId: 'req-chat', rounds: 8, toolCalls: 8 });
  expect(logLines().map((line) => line.message)).not.toContain('Chat answered');
});

test("never logs the user's messages or the model's text", async () => {
  await chat(
    [toolTurn(['search_spools', { brand: 'Prusament' }]), textTurn('PRIVATE-ANSWER-TEXT')],
    [{ role: 'user', content: 'PRIVATE-QUESTION-TEXT' }],
  );

  const everything = JSON.stringify(allLines());
  expect(everything).not.toContain('PRIVATE-QUESTION-TEXT');
  expect(everything).not.toContain('PRIVATE-ANSWER-TEXT');
});

test('a rejected call is bracketed by Request started / Request completed, with the rejection in between', async () => {
  ddbMock.on(GetCommand, MEMBER_KEY).resolves({});

  await chat([textTurn('never sent')]);

  const web = allLines().filter((line) => line.layer === 'web' || line.phase === undefined);
  expect(web.map((line) => [line.level, line.message])).toEqual([
    ['INFO', 'Request started'],
    ['WARN', 'Rejected a chat request without access'],
    ['INFO', 'Request completed'],
  ]);
});
