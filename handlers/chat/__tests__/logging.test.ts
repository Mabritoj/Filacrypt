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

type Line = Record<string, unknown> & { message: string; level: string; correlationId?: string };
let logLines: () => Line[];

beforeEach(() => {
  jest.restoreAllMocks();
  ddbMock.reset();
  mockStreamTurn.mockReset();
  ddbMock.on(GetCommand).resolves({});
  ddbMock.on(GetCommand, MEMBER_KEY).resolves({ Item: memberItem('owner') });
  ddbMock.on(QueryCommand).resolves({ Items: [] });
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  logLines = () => logSpy.mock.calls.map(([line]) => JSON.parse(line as string));
});

async function chat(turns: ModelTurn[], messages: unknown[] = [{ role: 'user', content: 'what black PLA do I have?' }]) {
  mockStreamTurn.mockImplementation(scriptedTurns(turns).streamTurn);
  await invoke(chatEvent({ workspaceId: 'ws-1', messages }, { requestId: 'req-chat' }), fakeResponseStream().writable);
}

test('a plain answer logs its arrival and its end, under the call ID', async () => {
  await chat([textTurn('You have 3 spools.')], [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]);

  expect(logLines()).toEqual([
    expect.objectContaining({ level: 'INFO', message: 'Incoming chat request', service: 'chat-handler', correlationId: 'req-chat' }),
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

test('each tool call is one line: tool, its input, how many spools it returned', async () => {
  ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('s-1'), spoolItem('s-2')] });

  await chat([toolTurn(['search_spools', { colorFamily: 'black', materialType: 'PLA' }]), textTurn('Two.')]);

  expect(logLines().map((line) => line.message)).toEqual(['Incoming chat request', 'Chat tool called', 'Chat answered']);
  expect(logLines()[1]).toMatchObject({
    level: 'INFO',
    correlationId: 'req-chat',
    tool: 'search_spools',
    input: { colorFamily: 'black', materialType: 'PLA' },
    spools: 2,
    round: 1,
  });
  expect(logLines()[2]).toMatchObject({ rounds: 2, toolCalls: 1 });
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
  expect(last).toMatchObject({ level: 'WARN', message: 'Chat stopped at the tool-round limit', correlationId: 'req-chat', rounds: 5, toolCalls: 5 });
  expect(logLines().map((line) => line.message)).not.toContain('Chat answered');
});

test("never logs the user's messages or the model's text", async () => {
  await chat(
    [toolTurn(['search_spools', { brand: 'Prusament' }]), textTurn('PRIVATE-ANSWER-TEXT')],
    [{ role: 'user', content: 'PRIVATE-QUESTION-TEXT' }],
  );

  const everything = JSON.stringify(logLines());
  expect(everything).not.toContain('PRIVATE-QUESTION-TEXT');
  expect(everything).not.toContain('PRIVATE-ANSWER-TEXT');
});

test('a rejected call still logs its arrival before the rejection', async () => {
  ddbMock.on(GetCommand, MEMBER_KEY).resolves({});

  await chat([textTurn('never sent')]);

  expect(logLines().map((line) => [line.level, line.message])).toEqual([
    ['INFO', 'Incoming chat request'],
    ['WARN', 'Rejected a non-member chat request'],
  ]);
});
