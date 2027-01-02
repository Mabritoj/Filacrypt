import type { AssistantModel, ModelRequest } from 'assistant-model';
import { AssistantService, BEDROCK_MODEL_ID, MAX_TOKENS, SYSTEM_PROMPT } from './index.js';

function recordingModel() {
  const requests: ModelRequest[] = [];
  const model: AssistantModel = {
    async streamTurn(request, onText) {
      requests.push(request);
      onText('hi');
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] };
    },
  };
  return { model, requests };
}

test('sends the pinned model, limits and prompt with the given tools, messages and context', async () => {
  const { model, requests } = recordingModel();
  const tools = [{ name: 't' }];
  const messages = [{ role: 'user', content: 'how much PLA?' }];

  await new AssistantService({ model }).streamTurn(messages, tools, 'Today is Monday.', () => {});

  expect(requests).toEqual([
    {
      model: BEDROCK_MODEL_ID,
      max_tokens: MAX_TOKENS,
      output_config: { effort: 'low' },
      // Only what is the same for everyone is kept for the next question.
      system: [
        { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: 'Today is Monday.' },
      ],
      tools,
      messages,
    },
  ]);
});

// IAM allows exactly this inference profile: infrastructure.test.ts checks that
// template.yaml and the permissions boundary name the same one.
test('pins Haiku 5.5 through the us. inference profile', () => {
  expect(BEDROCK_MODEL_ID).toBe('us.anthropic.claude-haiku-5-5');
});

test('passes text deltas through and returns the turn', async () => {
  const { model } = recordingModel();
  const deltas: string[] = [];

  const turn = await new AssistantService({ model }).streamTurn([], [], '', (d) => deltas.push(d));

  expect(deltas).toEqual(['hi']);
  expect(turn.stop_reason).toBe('end_turn');
});

test('tells the model it can only look, and must look before it answers', () => {
  expect(SYSTEM_PROMPT).toContain('Always call a tool before you say what is in the workspace.');
  expect(SYSTEM_PROMPT).toContain('You cannot add, change or delete anything.');
});

test('tells the model that cards are only shown when it asks for it', () => {
  expect(SYSTEM_PROMPT).toContain('People see only your words, unless you call show_cards.');
});

test('tells the model to answer only about what is in Filacrypt', () => {
  expect(SYSTEM_PROMPT).toContain('- Only questions about what is in Filacrypt');
});
