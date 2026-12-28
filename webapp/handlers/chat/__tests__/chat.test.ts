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
import { TOOL_DEFINITIONS } from '../util/tools.js';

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
    expect(Object.keys(request).sort()).toEqual(['max_tokens', 'messages', 'model', 'system', 'tools']);
    expect(request.model).toBe('us.anthropic.claude-haiku-4-5-20251001-v1:0');
    expect(request.max_tokens).toBe(4096);
    expect(request.tools).toBe(TOOL_DEFINITIONS);
    expect(request.system).toMatch(/^You are the inventory assistant for Filacrypt/);
    expect(JSON.stringify(request)).not.toContain('cache_control');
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

  test('runs a tool, emits its spool IDs before the answer, and feeds the result back', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('sp-1')] });

    const { events, requests } = await chat([toolTurn(['search_spools', { colorFamily: 'black' }]), textTurn('One black spool.')]);

    expect(events).toEqual([
      { type: 'spools', ids: ['sp-1'] },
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

  test('runs every tool call in a turn, with one spools event each', async () => {
    ddbMock.on(GetCommand, spoolKey('a')).resolves({ Item: spoolItem('a') });
    ddbMock.on(GetCommand, spoolKey('b')).resolves({ Item: spoolItem('b') });

    const { events, requests } = await chat([
      toolTurn(['get_spool_details', { spoolId: 'a' }], ['get_spool_details', { spoolId: 'b' }]),
      textTurn('done'),
    ]);

    expect(events.slice(0, 2)).toEqual([
      { type: 'spools', ids: ['a'] },
      { type: 'spools', ids: ['b'] },
    ]);
    expect(toolResults(requests[1]).map((r) => r.tool_use_id)).toEqual(['tu-0', 'tu-1']);
  });

  test('stops after 5 tool rounds with an error, then done', async () => {
    const { events, requests } = await chat(Array.from({ length: 10 }, () => toolTurn(['get_workspace_summary', {}])));

    expect(requests).toHaveLength(5);
    expect(events.slice(-2)).toEqual([
      { type: 'error', message: 'I could not finish that in a reasonable number of steps. Try a narrower question.' },
      { type: 'done' },
    ]);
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

describe('search_spools', () => {
  test('searches the request workspace, ignoring a workspaceId from the model', async () => {
    const { requests } = await chat([toolTurn(['search_spools', { workspaceId: 'ws-evil', brand: 'prusa' }]), textTurn('ok')]);

    expect(ddbMock.commandCalls(QueryCommand)[0].args[0].input.ExpressionAttributeValues).toMatchObject({
      ':pk': 'WORKSPACE#ws-1',
    });
    expect(JSON.parse(toolResults(requests[1])[0].content)).toHaveLength(0);
  });

  test('returns trimmed spool records', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('sp-1')] });

    const { requests } = await chat([toolTurn(['search_spools', {}]), textTurn('ok')]);

    expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual([
      {
        id: 'sp-1', brand: 'Prusament', materialType: 'PLA', materialName: 'Galaxy Black', colorHex: '#000000',
        tags: ['glitter'], filamentDiameterMm: 1.75, remainingWeightG: 720, netWeightG: 1000, status: 'in_use',
        storageLocation: 'Shelf A',
      },
    ]);
  });

  test('lowStockOnly filters against the workspace threshold', async () => {
    ddbMock.on(GetCommand, WORKSPACE_KEY).resolves({ Item: { ...WORKSPACE_KEY.Key, lowStockThresholdG: 500 } });
    ddbMock.on(QueryCommand).resolves({
      Items: [spoolItem('low', { remainingWeightG: 499 }), spoolItem('fine', { remainingWeightG: 500 })],
    });

    const { events } = await chat([toolTurn(['search_spools', { lowStockOnly: true }]), textTurn('ok')]);

    expect(events[0]).toEqual({ type: 'spools', ids: ['low'] });
  });

  test.each([
    ['the workspace record is missing', undefined],
    ['the threshold is not a number', { ...WORKSPACE_KEY.Key, lowStockThresholdG: 'lots' }],
  ])('lowStockOnly falls back to 200 g when %s', async (_case, item) => {
    ddbMock.on(GetCommand, WORKSPACE_KEY).resolves({ Item: item });
    ddbMock.on(QueryCommand).resolves({
      Items: [spoolItem('low', { remainingWeightG: 199 }), spoolItem('fine', { remainingWeightG: 200 })],
    });

    const { events } = await chat([toolTurn(['search_spools', { lowStockOnly: true }]), textTurn('ok')]);

    expect(events[0]).toEqual({ type: 'spools', ids: ['low'] });
  });

  test('reads no workspace record unless lowStockOnly is set', async () => {
    await chat([toolTurn(['search_spools', { brand: 'X' }]), textTurn('ok')]);

    const keys = ddbMock.commandCalls(GetCommand).map((c) => c.args[0].input.Key);
    expect(keys).not.toContainEqual(WORKSPACE_KEY.Key);
  });
});

describe('get_spool_details', () => {
  test('returns every stored field except the table keys, and the spool ID', async () => {
    ddbMock.on(GetCommand, spoolKey('sp-1')).resolves({ Item: spoolItem('sp-1', { minNozzleTempC: 210 }) });

    const { events, requests } = await chat([toolTurn(['get_spool_details', { spoolId: 'sp-1' }]), textTurn('ok')]);

    expect(events[0]).toEqual({ type: 'spools', ids: ['sp-1'] });
    const result = JSON.parse(toolResults(requests[1])[0].content);
    expect(result).toMatchObject({ id: 'sp-1', minNozzleTempC: 210, addedBy: 'user-1' });
    expect(result).not.toHaveProperty('PK');
  });

  test('reports a spool that is not in this workspace as an error result', async () => {
    const { events, requests } = await chat([toolTurn(['get_spool_details', { spoolId: 'nope' }]), textTurn('ok')]);

    expect(events.filter((e) => e.type === 'spools')).toEqual([]);
    expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({ error: 'Spool nope not found in this workspace.' });
  });
});

describe('get_workspace_summary', () => {
  test('returns totals and no spool IDs', async () => {
    ddbMock.on(GetCommand, WORKSPACE_KEY).resolves({ Item: { ...WORKSPACE_KEY.Key, lowStockThresholdG: 200 } });
    ddbMock.on(QueryCommand).resolves({
      Items: [
        spoolItem('a', { brand: 'Prusament', materialType: 'PLA', remainingWeightG: 100 }),
        spoolItem('b', { brand: 'Polymaker', materialType: 'PETG', remainingWeightG: 800 }),
      ],
    });

    const { events, requests } = await chat([toolTurn(['get_workspace_summary', {}]), textTurn('ok')]);

    expect(events.filter((e) => e.type === 'spools')).toEqual([]);
    expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({
      spoolCount: 2,
      totalRemainingG: 900,
      brandCount: 2,
      lowStockCount: 1,
      byMaterial: { PLA: 1, PETG: 1 },
    });
  });
});

test('an unknown tool becomes an error result, not a failed answer', async () => {
  const { events, requests } = await chat([toolTurn(['delete_everything', {}]), textTurn('Sorry.')]);

  expect(JSON.parse(toolResults(requests[1])[0].content)).toEqual({ error: 'Unknown tool: delete_everything' });
  expect(events).toEqual([{ type: 'text', delta: 'Sorry.' }, { type: 'done' }]);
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
  ])('%s %j', async (tool, input, error) => {
    const { events, requests } = await chat([toolTurn([tool, input]), textTurn('Let me try again.')]);

    expect(JSON.parse(toolResults(requests[1])[0].content).error).toContain(error);
    expect(events).toEqual([{ type: 'text', delta: 'Let me try again.' }, { type: 'done' }]);
    expect(ddbMock.commandCalls(QueryCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(GetCommand).map((call) => call.args[0].input.Key)).toEqual([MEMBER_KEY.Key]);
  });

  test('every filter it is offered is accepted', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [spoolItem('sp-1')] });
    const all = {
      colorFamily: 'black', materialType: 'PLA', tag: 'glitter', brand: 'prusament', nameContains: 'galaxy',
      diameterMm: 1.75, storageLocation: 'shelf', status: 'in_use', lowStockOnly: false,
    };
    expect(Object.keys(all)).toEqual(Object.keys(TOOL_DEFINITIONS[0].input_schema.properties));

    const { events } = await chat([toolTurn(['search_spools', all]), textTurn('One.')]);

    expect(events[0]).toEqual({ type: 'spools', ids: ['sp-1'] });
  });
});
