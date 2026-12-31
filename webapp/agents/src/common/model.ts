/** The one place that talks to a model: Claude Haiku 5.5 on Amazon Bedrock. */
import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk';
import type Anthropic from '@anthropic-ai/sdk';

export interface ModelRequest {
  system: string;
  tools: Anthropic.Tool[];
  messages: Anthropic.MessageParam[];
}

/** One model call. Tests pass a scripted one, so they need no AWS account. */
export type CallModel = (request: ModelRequest) => Promise<Pick<Anthropic.Message, 'content' | 'stop_reason'>>;

/**
 * An inference profile, not the bare model ID: Bedrock only serves this model
 * through one. infrastructure/agents.yaml allows exactly this profile, so
 * changing it means changing both.
 */
export const MODEL_ID = 'us.anthropic.claude-haiku-5-5';

/** Thinking counts toward this, so it's far above the few hundred tokens a tool call takes. */
const MAX_TOKENS = 4_096;
const TIMEOUT_MS = 60_000;

let client: AnthropicBedrock | undefined;

export const callBedrock: CallModel = async ({ system, tools, messages }) => {
  client ??= new AnthropicBedrock({ awsRegion: process.env.BEDROCK_REGION ?? 'us-east-1', timeout: TIMEOUT_MS, maxRetries: 2 });
  return client.messages.create({
    model: MODEL_ID,
    max_tokens: MAX_TOKENS,
    output_config: { effort: 'medium' },
    // One tool at a time: a question to the caller pauses the whole conversation.
    tool_choice: { type: 'auto', disable_parallel_tool_use: true },
    system,
    tools,
    messages,
  });
};
