import type { Writable } from 'stream';
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { mockClient } from 'aws-sdk-client-mock';
import type { ModelRequest, ModelTurn } from 'assistant-model';
import type { ChatEvent } from '../types.js';

/** A Function URL event as the website sends it. */
export function chatEvent(
  body: unknown,
  {
    token = 'Bearer t',
    headers = {},
    requestId,
  }: { token?: string | null; headers?: Record<string, string>; requestId?: string } = {},
): ChatEvent {
  return {
    headers: { ...(token === null ? {} : { authorization: token }), ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    ...(requestId ? { requestContext: { requestId } } : {}),
  };
}

/** Collects what the handler writes; `events()` parses the NDJSON lines. */
export function fakeResponseStream() {
  const chunks: string[] = [];
  const stream = {
    ended: false,
    write(chunk: string) {
      chunks.push(chunk);
      return true;
    },
    end() {
      stream.ended = true;
    },
  };
  return {
    stream,
    writable: stream as unknown as Writable,
    chunks,
    events: () => chunks.flatMap((c) => c.split('\n').filter(Boolean)).map((line) => JSON.parse(line)),
  };
}

/** A queue of model turns; each `streamTurn` call replays the next one's text, then returns it. */
export function scriptedTurns(turns: ModelTurn[]) {
  const requests: ModelRequest[] = [];
  let next = 0;
  const streamTurn = async (request: ModelRequest, onText: (delta: string) => void): Promise<ModelTurn> => {
    // Snapshot: the orchestrator keeps appending to the same messages array.
    requests.push({ ...request, messages: [...request.messages] });
    const turn = turns[next++];
    if (!turn) throw new Error('scriptedTurns: no turn left');
    for (const block of turn.content) if (block.type === 'text') onText(block.text ?? '');
    return turn;
  };
  return { streamTurn, requests };
}

export const textTurn = (text: string): ModelTurn => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

export const toolTurn = (...calls: [name: string, input: Record<string, unknown>][]): ModelTurn => ({
  stop_reason: 'tool_use',
  content: calls.map(([name, input], i) => ({ type: 'tool_use', id: `tu-${i}`, name, input })),
});

/** Stored items, as DynamoDB returns them. */
export const memberItem = (role: string, filamentPermissions?: Record<string, boolean>) => ({
  PK: 'WORKSPACE#ws-1',
  SK: 'MEMBER#user-1',
  role,
  ...(filamentPermissions ? { filamentPermissions } : {}),
});

export const spoolItem = (id: string, overrides: Record<string, unknown> = {}) => ({
  PK: 'WORKSPACE#ws-1',
  SK: `SPOOL#${id}`,
  type: 'SPOOL',
  id,
  workspaceId: 'ws-1',
  brand: 'Prusament',
  materialType: 'PLA',
  materialName: 'Galaxy Black',
  tags: ['glitter'],
  colorHex: '#000000',
  netWeightG: 1000,
  remainingWeightG: 720,
  filamentDiameterMm: 1.75,
  status: 'in_use',
  storageLocation: 'Shelf A',
  addedBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

/** GetCommand matchers, by key. */
export const MEMBER_KEY = { Key: { PK: 'WORKSPACE#ws-1', SK: 'MEMBER#user-1' } };
export const WORKSPACE_KEY = { Key: { PK: 'WORKSPACE#ws-1', SK: 'METADATA' } };
export const spoolKey = (id: string) => ({ Key: { PK: 'WORKSPACE#ws-1', SK: `SPOOL#${id}` } });

/**
 * Answers reads from these stored items, whichever workspace they are in, and
 * says what was read, as "partition item". So a read in the wrong one is found
 * out, and not just answered with nothing.
 */
export function storeWith(ddbMock: ReturnType<typeof mockClient>, items: Record<string, unknown>[]) {
  ddbMock.on(GetCommand).callsFake(({ Key }) => ({ Item: items.find(({ PK, SK }) => PK === Key.PK && SK === Key.SK) }));
  ddbMock.on(QueryCommand).callsFake(({ IndexName, ExpressionAttributeValues: values }) => ({
    Items: items.filter(({ PK, SK, GSI1PK }) =>
      IndexName === 'GSI1' ? GSI1PK === values[':userId'] : PK === values[':pk'] && String(SK).startsWith(values[':skPrefix'] ?? ''),
    ),
  }));
  return {
    reads: () =>
      ddbMock.calls().map(({ args }) => {
        const { Key, ExpressionAttributeValues: values } = args[0].input as {
          Key?: { PK: string; SK: string };
          ExpressionAttributeValues?: Record<string, string>;
        };
        return Key ? `${Key.PK} ${Key.SK}` : `${values?.[':pk'] ?? values?.[':userId']} ${values?.[':skPrefix'] ?? ''}`.trim();
      }),
  };
}
