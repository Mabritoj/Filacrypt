/**
 * The chat orchestrator, driven through the handler against mocked DynamoDB
 * and a scripted model: the conversation loop and every tool.
 */
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { ModelTurn } from 'assistant-model';
import {
  chatEvent,
  fakeResponseStream,
  memberItem,
  scriptedTurns,
  spoolItem,
  spoolKey,
  storeWith,
  textTurn,
  toolTurn,
  MEMBER_KEY,
  WORKSPACE_KEY,
} from './helpers.js';

const mockStreamTurn = jest.fn();
jest.mock('assistant-model', () => ({
  getAssistantModel: () => ({ streamTurn: (...args: unknown[]) => mockStreamTurn(...args) }),
}));
jest.mock('workspace-auth', () => ({
  ...jest.requireActual('workspace-auth'),
  verifyBearerToken: jest.fn().mockResolvedValue('user-1'),
}));

import { handler } from '../index.js';
import { TOOL_DEFINITIONS } from 'tool-service';
import { SHOW_CARDS } from '../util/showCards.js';

const ddbMock = mockClient(DynamoDBDocumentClient);
const invoke = handler as unknown as (event: unknown, stream: unknown) => Promise<void>;

/** Runs one chat request with the given model turns; returns the events and model requests. */
async function chat(turns: ModelTurn[], messages: unknown[] = [{ role: 'user', content: 'hi' }]) {
  const script = scriptedTurns(turns);
  mockStreamTurn.mockImplementation(script.streamTurn);
  const out = fakeResponseStream();
  await invoke(chatEvent({ workspaceId: 'ws-1', messages }), out.writable);
  return { events: out.events(), requests: script.requests };
}

/** The tool_result blocks the orchestrator sent back in the request after a tool turn. */
function toolResults(request: { messages: { role: string; content: unknown }[] }) {
  return request.messages.at(-1)!.content as { type: string; tool_use_id: string; content: string }[];
}

beforeEach(() => {
  ddbMock.reset();
  mockStreamTurn.mockReset();
  ddbMock.on(GetCommand).resolves({});
  ddbMock.on(GetCommand, MEMBER_KEY).resolves({ Item: memberItem('owner') });
  ddbMock.on(QueryCommand).resolves({ Items: [] });
});

describe('conversation loop', () => {
  test('streams the answer text, then done', async () => {
    const { events } = await chat([textTurn('You have 3 spools.')]);

    expect(events).toEqual([{ type: 'text', delta: 'You have 3 spools.' }, { type: 'done' }]);
  });

  test('sends the pinned model request: model, limits, prompt, tools, and nothing else', async () => {
    const { requests } = await chat([textTurn('ok')]);

    const request = requests[0] as unknown as Record<string, unknown>;
    expect(Object.keys(request).sort()).toEqual(['max_tokens', 'messages', 'model', 'output_config', 'system', 'tools']);
    expect(request.model).toBe('us.anthropic.claude-haiku-5-5');
    expect(request.max_tokens).toBe(8192);
    expect(request.tools).toEqual([...TOOL_DEFINITIONS, SHOW_CARDS]);
    expect(request.system).toEqual([
      { type: 'text', text: expect.stringMatching(/^You are the assistant in Filacrypt/), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: expect.stringMatching(/^Today is /) },
    ]);
  });

  test('starts the conversation with a message from the user', async () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', content: `m${i}` }));

    const { requests } = await chat([textTurn('ok')], history);

    expect(requests[0].messages).toEqual(history.slice(1));
  });

  test('leaves out the empty answer an earlier failure left behind', async () => {
    const { requests } = await chat([textTurn('ok')], [
      { role: 'user', content: 'what black filament do I have?' },
      { role: 'assistant', content: '' },
      { role: 'user', content: 'and now?' },
    ]);

    expect(requests[0].messages).toEqual([
      { role: 'user', content: 'what black filament do I have?' },
      { role: 'user', content: 'and now?' },
    ]);
  });

  test('runs a tool and feeds the result back, without showing the spools it found', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('sp-1')] });

    const { events, requests } = await chat([toolTurn(['search_spools', { colorFamily: 'black' }]), textTurn('One black spool.')]);

    expect(events).toEqual([
      { type: 'step', lookingAt: 'spools' },
      { type: 'text', delta: 'One black spool.' },
      { type: 'done' },
    ]);
    const second = requests[1];
    expect(second.messages.at(-2)).toEqual({ role: 'assistant', content: toolTurn(['search_spools', { colorFamily: 'black' }]).content });
    expect(second.messages.at(-1)!.role).toBe('user');
    expect(toolResults(second)).toEqual([
      { type: 'tool_result', tool_use_id: 'tu-0', content: expect.stringContaining('"id":"sp-1"') },
    ]);
  });

  test('runs every tool call in a turn', async () => {
    ddbMock.on(GetCommand, spoolKey('a')).resolves({ Item: spoolItem('a') });
    ddbMock.on(GetCommand, spoolKey('b')).resolves({ Item: spoolItem('b') });

    const { requests } = await chat([
      toolTurn(['get_spool_details', { spoolId: 'a' }], ['get_spool_details', { spoolId: 'b' }]),
      textTurn('done'),
    ]);

    expect(toolResults(requests[1]).map((r) => r.tool_use_id)).toEqual(['tu-0', 'tu-1']);
  });

  test('stops after 8 tool rounds with an error, then done', async () => {
    const { events, requests } = await chat(Array.from({ length: 10 }, () => toolTurn(['get_workspace_summary', {}])));

    expect(requests).toHaveLength(8);
    expect(events.slice(-2)).toEqual([
      { type: 'error', message: 'I could not finish that in a reasonable number of steps. Try a narrower question.' },
      { type: 'done' },
    ]);
  });
});

describe('how an answer ends', () => {
  test('hands everything the model said back to it unchanged, its thinking included', async () => {
    const turn = toolTurn(['get_workspace_summary', {}]);
    const content = [{ type: 'thinking', thinking: '', signature: 'abc' }, ...turn.content];

    const { requests } = await chat([{ ...turn, content }, textTurn('ok')]);

    expect(requests[1].messages.at(-2)).toEqual({ role: 'assistant', content });
    expect(requests[1].system).toEqual(requests[0].system);
  });

  test('puts what it says after looking something up in a paragraph of its own', async () => {
    const turn = toolTurn(['get_workspace_summary', {}]);

    const { events } = await chat([{ ...turn, content: [{ type: 'text', text: 'Let me look.' }, ...turn.content] }, textTurn('Three.')]);

    expect(events.flatMap(({ delta = [] }) => delta).join('')).toBe('Let me look.\n\nThree.');
  });

  test.each([
    ['refusal', "I can't help with that. Ask me about your spools, printers, prints or projects."],
    ['max_tokens', 'That answer got too long. Try a narrower question.'],
    ['model_context_window_exceeded', 'That was too much to look at. Try a narrower question.'],
    ['end_turn', 'No answer came back. Try asking again.'],
  ])('says so when it stops with %s and nothing to show', async (stop_reason, message) => {
    const { events } = await chat([{ stop_reason, content: [] }]);

    expect(events).toEqual([{ type: 'error', message }, { type: 'done' }]);
  });
});

describe('show_cards', () => {
  const SEARCH = toolTurn(['search_spools', {}]);
  /** An answer with the call for its cards in the same turn. */
  const answerAndShow = (text: string, input: Record<string, unknown>): ModelTurn => ({
    stop_reason: 'tool_use',
    content: [{ type: 'text', text }, { type: 'tool_use', id: 'show', name: 'show_cards', input }],
  });
  beforeEach(() => {
    ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('old', { remainingWeightG: 10 }), spoolItem('new'), spoolItem('mid', { remainingWeightG: 300 })] });
  });

  test('shows what it chose, and the answer is done without asking the model again', async () => {
    const { events, requests } = await chat([SEARCH, answerAndShow('This one.', { spoolIds: ['old', 'old'] })]);

    expect(events).toEqual([
      { type: 'step', lookingAt: 'spools' },
      { type: 'text', delta: 'This one.' },
      { type: 'spools', ids: ['old'] },
      { type: 'done' },
    ]);
    expect(requests).toHaveLength(2);
  });

  test('shows everything that was found, the fullest first, without having to name it', async () => {
    const { events } = await chat([SEARCH, answerAndShow('All three.', { allFound: 'spools' })]);

    expect(events).toContainEqual({ type: 'spools', ids: ['new', 'mid', 'old'] });
  });

  test('lets the model go on when it has not answered yet', async () => {
    const { events, requests } = await chat([SEARCH, toolTurn(['show_cards', { spoolIds: ['new'] }]), textTurn('Here.')]);

    expect(JSON.parse(toolResults(requests[2])[0].content)).toEqual({ shown: 1 });
    expect(events.slice(1)).toEqual([{ type: 'spools', ids: ['new'] }, { type: 'text', delta: 'Here.' }, { type: 'done' }]);
  });

  test('cards alone are an answer', async () => {
    const { events } = await chat([SEARCH, toolTurn(['show_cards', { spoolIds: ['new'] }]), { stop_reason: 'end_turn', content: [] }]);

    expect(events.slice(1)).toEqual([{ type: 'spools', ids: ['new'] }, { type: 'done' }]);
  });

  test('does not end an answer that still looks something up', async () => {
    const turn = answerAndShow('This one, and', { spoolIds: ['new'] });
    const { events } = await chat([SEARCH, { ...turn, content: [...turn.content, ...toolTurn(['get_workspace_summary', {}]).content] }, textTurn('three in all.')]);

    expect(events.at(-2)).toEqual({ type: 'text', delta: '\n\nthree in all.' });
  });

  test('shows the projects it chose, and no spools that came with them', async () => {
    const project = (id: string) => ({ PK: 'WORKSPACE#ws-1', SK: `PROJECT#${id}`, type: 'PROJECT', id, name: id, workspaceId: 'ws-1', version: 1, choices: [], createdAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-01T00:00:00.000Z' });
    storeWith(ddbMock, [memberItem('admin'), spoolItem('new'), project('lamp'), project('vase')]);

    const { events } = await chat([toolTurn(['search_spools', {}], ['list_projects', {}]), answerAndShow('The lamp.', { projectIds: ['lamp', 'made-up'] })]);

    expect(events.slice(-3)).toEqual([{ type: 'text', delta: 'The lamp.' }, { type: 'projects', ids: ['lamp'] }, { type: 'done' }]);
  });

  test('leaves out a spool no tool found', async () => {
    const { events } = await chat([SEARCH, answerAndShow('These.', { spoolIds: ['made-up', 'new'] })]);

    expect(events).toContainEqual({ type: 'spools', ids: ['new'] });
  });

  test.each([
    [{ spoolIds: ['made-up'] }, 'There is nothing to show'],
    [{}, 'There is nothing to show'],
    [{ spoolIds: 'new' }, 'spoolIds must be a list'],
    [{ spoolIds: Array.from({ length: 31 }, (_, i) => `s-${i}`) }, 'spoolIds can have at most 30'],
    [{ allFound: 'projects' }, 'There is nothing to show'],
    [{ allFound: true }, 'allFound'],
    [{ spools: ['new'] }, "spools isn't a known field"],
  ])('%j goes back to the model as an error, and shows nothing', async (input, error) => {
    const { events, requests } = await chat([SEARCH, answerAndShow('These.', input), textTurn('Sorry.')]);

    expect(JSON.parse(toolResults(requests[2])[0].content).error).toContain(error);
    expect(events.filter(({ type }) => type === 'spools')).toEqual([]);
    expect(events.at(-1)).toEqual({ type: 'done' });
  });
});

describe('permission', () => {
  test('reads the caller membership in the requested workspace before calling the model', async () => {
    await chat([textTurn('ok')]);

    expect(ddbMock.commandCalls(GetCommand)[0].args[0].input).toMatchObject(MEMBER_KEY);
  });

  test('a member with filament:read may chat', async () => {
    ddbMock.on(GetCommand, MEMBER_KEY).resolves({
      Item: memberItem('member', { create: false, read: true, update: false, delete: false }),
    });

    const { events } = await chat([textTurn('ok')]);

    expect(events.at(-1)).toEqual({ type: 'done' });
    expect(events).not.toContainEqual(expect.objectContaining({ type: 'error' }));
  });
});

describe('another workspace of theirs', () => {
  const inClub = (item: Record<string, unknown>) => ({ ...item, PK: 'WORKSPACE#club' });

  test('is looked in, but its spools can not be shown: the page does not have them', async () => {
    storeWith(ddbMock, [memberItem('owner'), inClub(memberItem('member', { read: true })), inClub(spoolItem('club-1'))]);

    const { events, requests } = await chat([
      toolTurn(['search_spools', { workspaceId: 'club' }]),
      toolTurn(['show_cards', { spoolIds: ['club-1'] }]),
      textTurn('One.'),
    ]);

    expect(events.map(({ type }) => type)).toEqual(['step', 'text', 'done']);
    expect(JSON.parse(toolResults(requests[1])[0].content)).toMatchObject({ count: 1, spools: [{ id: 'club-1' }] });
    expect(JSON.parse(toolResults(requests[2])[0].content).error).toContain('There is nothing to show');
  });

  test('that they may not see is an error for the model, not the end of the answer', async () => {
    storeWith(ddbMock, [memberItem('owner'), inClub(spoolItem('club-1'))]);

    const { events, requests } = await chat([toolTurn(['search_spools', { workspaceId: 'club' }]), textTurn('I cannot see that.')]);

    expect(JSON.parse(toolResults(requests[1])[0].content).error).toMatch(/^They can't look in that workspace/);
    expect(events.at(-1)).toEqual({ type: 'done' });
  });

  test('does not make up for one they have open but may not read: the model is not called', async () => {
    storeWith(ddbMock, [memberItem('member', { create: true, read: false }), inClub(memberItem('owner'))]);

    const { events, requests } = await chat([textTurn('never sent')]);

    expect(events).toEqual([{ type: 'error', message: "You don't have access to this workspace's filament." }, { type: 'done' }]);
    expect(requests).toEqual([]);
  });
});

describe('search_spools', () => {
  test('searches the open workspace when the model names none', async () => {
    const { requests } = await chat([toolTurn(['search_spools', { brand: 'prusa' }]), textTurn('ok')]);

    expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input.ExpressionAttributeValues).toMatchObject({
      ':pk': 'WORKSPACE#ws-1',
    });
    expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({ count: 0, totalRemainingG: 0, spools: [] });
  });

  test('returns trimmed spool records', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('sp-1')] });

    const { requests } = await chat([toolTurn(['search_spools', {}]), textTurn('ok')]);

    expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({
      count: 1,
      totalRemainingG: 720,
      spools: [
        {
          id: 'sp-1', brand: 'Prusament', materialType: 'PLA', materialName: 'Galaxy Black', colorHex: '#000000',
          tags: ['glitter'], filamentDiameterMm: 1.75, remainingWeightG: 720, netWeightG: 1000, status: 'in_use',
          storageLocation: 'Shelf A', createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
  });

  test('lowStockOnly filters against the workspace threshold', async () => {
    ddbMock.on(GetCommand, WORKSPACE_KEY).resolves({ Item: { ...WORKSPACE_KEY.Key, lowStockThresholdG: 500 } });
    ddbMock.on(QueryCommand).resolves({
      Items: [spoolItem('low', { remainingWeightG: 499 }), spoolItem('fine', { remainingWeightG: 500 })],
    });

    const { requests } = await chat([toolTurn(['search_spools', { lowStockOnly: true }]), textTurn('ok')]);

    expect(JSON.parse(toolResults(requests[1])[0].content).spools).toMatchObject([{ id: 'low' }]);
  });

  test.each([
    ['the workspace record is missing', undefined],
    ['the threshold is not a number', { ...WORKSPACE_KEY.Key, lowStockThresholdG: 'lots' }],
  ])('lowStockOnly falls back to 200 g when %s', async (_case, item) => {
    ddbMock.on(GetCommand, WORKSPACE_KEY).resolves({ Item: item });
    ddbMock.on(QueryCommand).resolves({
      Items: [spoolItem('low', { remainingWeightG: 199 }), spoolItem('fine', { remainingWeightG: 200 })],
    });

    const { requests } = await chat([toolTurn(['search_spools', { lowStockOnly: true }]), textTurn('ok')]);

    expect(JSON.parse(toolResults(requests[1])[0].content).spools).toMatchObject([{ id: 'low' }]);
  });

  test('reads no workspace record unless lowStockOnly is set', async () => {
    await chat([toolTurn(['search_spools', { brand: 'X' }]), textTurn('ok')]);

    const keys = ddbMock.commandCalls(GetCommand).map((c) => c.args[0].input.Key);
    expect(keys).not.toContainEqual(WORKSPACE_KEY.Key);
  });
});

describe('get_spool_details', () => {
  test('returns every stored field except the table keys and who added it', async () => {
    ddbMock.on(GetCommand, spoolKey('sp-1')).resolves({ Item: spoolItem('sp-1', { minNozzleTempC: 210 }) });

    const { requests } = await chat([toolTurn(['get_spool_details', { spoolId: 'sp-1' }]), textTurn('ok')]);

    const result = JSON.parse(toolResults(requests[1])[0].content);
    expect(result).toMatchObject({ id: 'sp-1', minNozzleTempC: 210 });
    for (const field of ['PK', 'addedBy', 'workspaceId']) expect(result).not.toHaveProperty(field);
  });

  test('reports a spool that is not in this workspace as an error result', async () => {
    const { requests } = await chat([toolTurn(['get_spool_details', { spoolId: 'nope' }]), textTurn('ok')]);

    expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({ error: 'Spool nope not found in this workspace.' });
  });
});

describe('get_workspace_summary', () => {
  test('returns totals', async () => {
    ddbMock.on(GetCommand, WORKSPACE_KEY).resolves({ Item: { ...WORKSPACE_KEY.Key, lowStockThresholdG: 200 } });
    ddbMock.on(QueryCommand).resolves({
      Items: [
        spoolItem('a', { brand: 'Prusament', materialType: 'PLA', remainingWeightG: 100 }),
        spoolItem('b', { brand: 'Polymaker', materialType: 'PETG', remainingWeightG: 800 }),
      ],
    });

    const { requests } = await chat([toolTurn(['get_workspace_summary', {}]), textTurn('ok')]);

    expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({
      spoolCount: 2,
      totalRemainingG: 900,
      brandCount: 2,
      lowStockCount: 1,
      byMaterial: { PLA: 1, PETG: 1 },
      remainingGByMaterial: { PLA: 100, PETG: 800 },
    });
  });
});

test('an unknown tool becomes an error result, not a failed answer', async () => {
  const { events, requests } = await chat([toolTurn(['delete_everything', {}]), textTurn('Sorry.')]);

  expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({ error: 'Unknown tool: delete_everything' });
  expect(events).toEqual([{ type: 'text', delta: 'Sorry.' }, { type: 'done' }]);
});

test('a name every object has is no tool either', async () => {
  const { requests } = await chat([toolTurn(['constructor', {}]), textTurn('Sorry.')]);

  expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({ error: 'Unknown tool: constructor' });
});

describe('input the model gets wrong goes back to it as an error, without reading any spools', () => {
  test.each([
    ['search_spools', { colorFamily: 'sparkly' }, 'colorFamily must be one of: '],
    ['search_spools', { materialType: 'pla' }, 'materialType must be one of: PLA, '],
    ['search_spools', { tag: 'shiny' }, 'tag must be one of: '],
    ['search_spools', { status: 'lost' }, 'status must be one of: in_use, '],
    ['search_spools', { diameterMm: '1.75' }, 'diameterMm must be one of: 1.75, 2.85, 3'],
    ['search_spools', { lowStockOnly: 'yes' }, 'lowStockOnly must be true or false'],
    ['search_spools', { brand: 'x'.repeat(81) }, 'brand can be at most 80 characters'],
    ['search_spools', { nameContains: 'x'.repeat(121) }, 'nameContains can be at most 120 characters'],
    ['search_spools', { storageLocation: ['Shelf A'] }, 'storageLocation must be text'],
    ['search_spools', { colour: 'black' }, "colour isn't a known field"],
    ['get_spool_details', {}, 'spoolId is required'],
    ['get_spool_details', { spoolId: 'sp-1#x' }, "spoolId isn't in the right format"],
    ['get_spool_history', {}, 'spoolId is required'],
    ['get_project', { projectId: 'x y' }, "projectId isn't in the right format"],
    ['list_printers', { nameContains: '' }, 'nameContains'],
    ['list_prints', { from: 'last week' }, 'from must be a day, such as 2026-12-28'],
    ['list_projects', { name: 'lamp' }, "name isn't a known field"],
  ])('%s %j', async (tool, input, error) => {
    const { events, requests } = await chat([toolTurn([tool, input]), textTurn('Let me try again.')]);

    expect(JSON.parse(toolResults(requests[1])[0].content).error).toContain(error);
    expect(events).toEqual([expect.objectContaining({ type: 'step' }), { type: 'text', delta: 'Let me try again.' }, { type: 'done' }]);
    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(0);
    // Who they are: once for the question and once for the tool.
    expect(ddbMock.commandCalls(GetCommand).map((call) => call.args[0].input.Key)).toEqual([MEMBER_KEY.Key, MEMBER_KEY.Key]);
  });

  test('every filter it is offered is accepted', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('sp-1')] });
    const all = {
      colorFamily: 'black', materialType: 'PLA', tag: 'glitter', brand: 'prusament', nameContains: 'galaxy',
      diameterMm: 1.75, storageLocation: 'shelf', status: 'in_use', lowStockOnly: false,
    };
    const { input_schema } = TOOL_DEFINITIONS.find(({ name }) => name === 'search_spools')!;
    expect(['workspaceId', ...Object.keys(all)]).toEqual(Object.keys(input_schema.properties));

    const { requests } = await chat([toolTurn(['search_spools', all]), textTurn('One.')]);

    expect(JSON.parse(toolResults(requests[1])[0].content)).toMatchObject({ count: 1, spools: [{ id: 'sp-1' }] });
  });
});
