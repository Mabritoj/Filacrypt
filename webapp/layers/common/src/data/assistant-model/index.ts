import AnthropicBedrock from '@anthropic-ai/bedrock-sdk';
import { requireEnv } from 'env-config';
import { createLogger, traceAsync } from 'logger';

const logger = createLogger('assistant-model');

/**
 * The only Bedrock (Claude) client. It sits in the data tier beside data-layer
 * and user-directory: callers see plain request and turn shapes, never the
 * SDK's stream events.
 */

export interface ModelMessage {
  role: string;
  content: unknown;
}

export interface ModelRequest {
  model: string;
  max_tokens: number;
  system: string;
  tools: unknown[];
  messages: ModelMessage[];
}

export interface ContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

export interface ModelTurn {
  stop_reason: string;
  content: ContentBlock[];
}

/** The slice of the SDK this module uses, so tests can stand in for it. */
export interface BedrockClient {
  messages: {
    stream(params: never): AsyncIterable<unknown> & { finalMessage(): Promise<unknown> };
  };
}

export interface AssistantModel {
  /**
   * Streams one model turn, calling `onText` with each text delta as it
   * arrives, and resolves with the complete turn once the stream ends.
   */
  streamTurn(request: ModelRequest, onText: (delta: string) => void): Promise<ModelTurn>;
}

export function createAssistantModel(getClient: () => BedrockClient): AssistantModel {
  // Traced as "bedrock.streamTurn": one entry and finish line per model turn.
  const streamTurn = traceAsync(logger, 'data', 'bedrock.streamTurn', async (request: ModelRequest, onText: (delta: string) => void) => {
    const stream = getClient().messages.stream(request as never);

    for await (const event of stream) {
      const e = event as { type: string; delta?: { type: string; text?: string } };
      if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') {
        onText(e.delta.text ?? '');
      }
    }

    return (await stream.finalMessage()) as ModelTurn;
  });
  return { streamTurn };
}

/**
 * Created on first use, not at module load, matching user-directory: a cold
 * start must not need AWS_REGION until a model call is actually made.
 */
let client: BedrockClient | undefined;

function getBedrockClient(): BedrockClient {
  client ??= new AnthropicBedrock({ awsRegion: requireEnv('AWS_REGION') }) as unknown as BedrockClient;
  return client;
}

export function getAssistantModel(): AssistantModel {
  return createAssistantModel(getBedrockClient);
}
