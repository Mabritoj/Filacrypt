import { getAssistantModel, type AssistantModel, type ModelMessage, type ModelTurn } from 'assistant-model';
import { createLogger, traceMethods } from 'logger';

const logger = createLogger('assistant-service');

/**
 * The Filacrypt inventory assistant: which model answers, what it is told, and
 * how long an answer may be. The conversation loop and the tools it can call
 * belong to the caller (the chat orchestrator), which coordinates this with
 * the spool and workspace services.
 */

export const MAX_TOKENS = 4096;

/**
 * Cross-region inference profile ID, not the bare model ID -- Bedrock rejects
 * newer models invoked by their plain foundation-model ID ("use an inference
 * profile") on this endpoint. This is also why assistant-model uses the legacy
 * `AnthropicBedrock` client (bedrock-runtime InvokeModelWithResponseStream),
 * not `AnthropicBedrockMantle`: Mantle's account-level entitlement for this
 * model did not clear even after Bedrock's "submit use case details" gate
 * cleared for bedrock-runtime, so we're on the endpoint that's actually proven
 * working.
 *
 * Hardcoded rather than an env var, deliberately: unlike Mantle (whose IAM
 * action authorizes against a *project*, with no per-model resource to scope
 * to), bedrock-runtime's IAM resource is this exact inference-profile ARN --
 * see the ChatFunction policy in template.yaml. So IAM already pins this role
 * to Haiku; hardcoding the ID too means changing it requires touching both
 * the code and the policy, not just one.
 */
export const BEDROCK_MODEL_ID = 'us.anthropic.claude-haiku-4-5-20251001-v1:0';

export const SYSTEM_PROMPT = [
  'You are the inventory assistant for Filacrypt, a 3D-printer filament tracker.',
  'Answer questions about the spools in this workspace using the provided tools.',
  'Always call a tool before stating what the user owns — never guess from memory.',
  'Be concise: a sentence or two. The UI renders matching spools as cards below your',
  'answer, so do not list every spool in prose. Weights are grams unless stated.',
  'You cannot add, edit or delete spools. If asked to, say so and suggest the',
  'Scan / Add spool button.',
].join(' ');

export { type ModelMessage, type ModelTurn };

export class AssistantService {
  private readonly model: AssistantModel;

  constructor({ model }: { model?: AssistantModel } = {}) {
    this.model = model ?? getAssistantModel();
  }

  /** Streams one assistant turn over `messages`, calling `onText` with each text delta. */
  streamTurn(messages: ModelMessage[], tools: unknown[], onText: (delta: string) => void): Promise<ModelTurn> {
    return this.model.streamTurn(
      { model: BEDROCK_MODEL_ID, max_tokens: MAX_TOKENS, system: SYSTEM_PROMPT, tools, messages },
      onText,
    );
  }
}

// Every method writes an entry and a finish line (layer "service", step "AssistantService.<method>").
traceMethods(AssistantService, logger, 'AssistantService');
