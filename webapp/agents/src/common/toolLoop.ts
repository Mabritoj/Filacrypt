/**
 * The loop at the heart of both agents: ask the model, run the tool it picked,
 * tell it the result, repeat. It stops when a tool finishes the job or needs an
 * answer from the caller.
 *
 * A question is an unfinished tool call. The caller's reply, which may come
 * minutes later in a new request, is that tool's result, so the model carries on
 * exactly where it stopped.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { createLogger } from 'logger';
import { z } from 'zod';
import type { CallModel } from './model.js';

const logger = createLogger('agent-loop');

/** A model that hasn't finished by now is going in circles. Counted per task, over all its turns. */
export const MAX_MODEL_CALLS = 12;

export type ToolResult<Answer> =
  /** Something for the model to read. `problem` marks it as a mistake to put right. */
  | { kind: 'tell'; content: unknown; problem?: boolean }
  /** Stop and ask the caller. */
  | { kind: 'ask'; question: string }
  /** Done. */
  | { kind: 'finish'; answer: Answer };

export interface AgentTool<Answer> {
  definition: Anthropic.Tool;
  run(input: unknown): Promise<ToolResult<Answer>>;
}

export const tell = (content: unknown) => ({ kind: 'tell', content }) as const;
export const problem = (content: string) => ({ kind: 'tell', content, problem: true }) as const;

/** A tool whose input is checked against `input` before `run` sees it. */
export function defineTool<Answer, Input>(options: {
  name: string;
  description: string;
  input: z.ZodType<Input>;
  run(input: Input): Promise<ToolResult<Answer>> | ToolResult<Answer>;
}): AgentTool<Answer> {
  const { $schema: _, ...schema } = z.toJSONSchema(options.input);
  return {
    definition: { name: options.name, description: options.description, input_schema: schema as Anthropic.Tool.InputSchema },
    async run(raw) {
      const parsed = options.input.safeParse(raw);
      return parsed.success ? options.run(parsed.data) : problem(z.prettifyError(parsed.error));
    },
  };
}

export type TurnResult<Answer> = Exclude<ToolResult<Answer>, { kind: 'tell' }>;

export class ToolLoop<Answer> {
  /** Only ever added to: Claude checks that the thinking it's shown again follows the same history. */
  private readonly messages: Anthropic.MessageParam[] = [];
  private readonly tools: Map<string, AgentTool<Answer>>;
  private waitingFor: string | undefined;
  private calls = 0;

  constructor(
    private readonly callModel: CallModel,
    private readonly system: string,
    tools: AgentTool<Answer>[],
  ) {
    this.tools = new Map(tools.map((tool) => [tool.definition.name, tool]));
  }

  /** Runs until the agent has a question or an answer. `said` is the first request, or the reply to its question. */
  async turn(said: string): Promise<TurnResult<Answer>> {
    this.messages.push({ role: 'user', content: this.waitingFor ? [toolResult(this.waitingFor, said)] : said });
    this.waitingFor = undefined;

    while (this.calls < MAX_MODEL_CALLS) {
      this.calls += 1;
      const reply = await this.callModel({
        system: this.system,
        tools: [...this.tools.values()].map(({ definition }) => definition),
        messages: this.messages,
      });
      // `refusal` and `max_tokens` can come with half a tool call: never run one of those.
      if (reply.stop_reason !== 'tool_use' && reply.stop_reason !== 'end_turn') {
        throw new Error(`The model stopped with "${reply.stop_reason}"`);
      }
      if (reply.content.length > 0) this.messages.push({ role: 'assistant', content: reply.content });

      const [call, ...extra] = reply.content.filter((block) => block.type === 'tool_use');
      if (!call) {
        this.messages.push({ role: 'user', content: 'Nobody reads plain text here. Carry on by calling a tool.' });
        continue;
      }

      const result = await this.runTool(call);
      if (result.kind === 'finish') return result;
      if (result.kind === 'ask' && extra.length === 0) {
        this.waitingFor = call.id;
        return result;
      }
      this.messages.push({
        role: 'user',
        content: [
          result.kind === 'ask' ? toolResult(call.id, 'Not asked. Call this tool alone.', true) : toolResult(call.id, result.content, result.problem),
          ...extra.map(({ id }) => toolResult(id, 'Not run. Call one tool at a time.', true)),
        ],
      });
    }
    throw new Error(`No answer after ${MAX_MODEL_CALLS} model calls`);
  }

  private async runTool({ name, input }: Anthropic.ToolUseBlock): Promise<ToolResult<Answer>> {
    const result: ToolResult<Answer> = (await this.tools.get(name)?.run(input)) ?? problem(`There is no tool called ${name}`);
    logger.info('Tool finished', { tool: name, outcome: result.kind, problem: result.kind === 'tell' && result.problem === true });
    return result;
  }
}

function toolResult(id: string, content: unknown, isError = false): Anthropic.ToolResultBlockParam {
  return {
    type: 'tool_result',
    tool_use_id: id,
    content: typeof content === 'string' ? content : JSON.stringify(content),
    ...(isError ? { is_error: true } : {}),
  };
}
