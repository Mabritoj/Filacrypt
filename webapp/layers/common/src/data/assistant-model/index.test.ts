import { createAssistantModel, getAssistantModel, type BedrockClient, type ModelRequest } from './index.js';

/** A fake client whose stream replays `events` and then resolves `final`. */
function fakeClient(events: unknown[], final: unknown) {
  const calls: unknown[] = [];
  const client: BedrockClient = {
    messages: {
      stream: (params: never) => {
        calls.push(params);
        return {
          async *[Symbol.asyncIterator]() {
            yield* events;
          },
          finalMessage: async () => final,
        };
      },
    },
  };
  return { client, calls };
}

const REQUEST: ModelRequest = {
  model: 'm',
  max_tokens: 10,
  output_config: { effort: 'low' },
  system: [{ type: 'text', text: 's' }],
  tools: [],
  messages: [{ role: 'user', content: 'hi' }],
};

test('passes the request through unchanged', async () => {
  const { client, calls } = fakeClient([], { stop_reason: 'end_turn', content: [] });

  await createAssistantModel(() => client).streamTurn(REQUEST, () => {});

  expect(calls).toEqual([REQUEST]);
});

test('forwards only text deltas, in order, and resolves with the final turn', async () => {
  const final = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: 'Hello there' }] };
  const { client } = fakeClient(
    [
      { type: 'message_start' },
      { type: 'content_block_delta', delta: { type: 'signature_delta', signature: 'x' } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello' } },
      { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{}' } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: ' there' } },
      { type: 'message_stop' },
    ],
    final,
  );
  const deltas: string[] = [];

  const turn = await createAssistantModel(() => client).streamTurn(REQUEST, (d) => deltas.push(d));

  expect(deltas).toEqual(['Hello', ' there']);
  expect(turn).toBe(final);
});

test('needs no AWS_REGION until a turn is actually streamed', () => {
  const saved = process.env.AWS_REGION;
  delete process.env.AWS_REGION;
  try {
    expect(() => getAssistantModel()).not.toThrow();
  } finally {
    process.env.AWS_REGION = saved;
  }
});
