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

test('sends the pinned model, token limit and prompt with the given tools and messages', async () => {
  const { model, requests } = recordingModel();
  const tools = [{ name: 't' }];
  const messages = [{ role: 'user', content: 'how much PLA?' }];

  await new AssistantService({ model }).streamTurn(messages, tools, () => {});

  expect(requests).toEqual([{ model: BEDROCK_MODEL_ID, max_tokens: MAX_TOKENS, system: SYSTEM_PROMPT, tools, messages }]);
});

// The IAM policy on ChatFunction allows exactly this inference profile; a
// change here needs the matching change in template.yaml.
test('pins Haiku 4.5 through the us. inference profile, 4096 tokens', () => {
  expect(BEDROCK_MODEL_ID).toBe('us.anthropic.claude-haiku-4-5-20251001-v1:0');
  expect(MAX_TOKENS).toBe(4096);
});

test('passes text deltas through and returns the turn', async () => {
  const { model } = recordingModel();
  const deltas: string[] = [];

  const turn = await new AssistantService({ model }).streamTurn([], [], (d) => deltas.push(d));

  expect(deltas).toEqual(['hi']);
  expect(turn.stop_reason).toBe('end_turn');
});

test('tells the model it cannot change spools and must use tools before answering', () => {
  expect(SYSTEM_PROMPT).toContain('Always call a tool before stating what the user owns');
  expect(SYSTEM_PROMPT).toContain('You cannot add, edit or delete spools.');
});
