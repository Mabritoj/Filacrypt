import { AssistantService } from 'assistant-service';
import { isDomainError } from 'domain-errors';
import { traceAsync } from 'logger';
import { MemberService } from 'member-service';
import { TOOL_DEFINITIONS, ToolService, type ToolOutcome } from 'tool-service';
import { describeContext } from '../util/context.js';
import { toModelHistory } from '../util/history.js';
import { logger } from '../util/logger.js';
import { MAX_TOOL_ITERATIONS, STEPS } from '../util/rounds.js';
import { chooseCards, SHOW_CARDS } from '../util/showCards.js';
import type { NdjsonWriter } from '../util/stream.js';
import type { ChatRequestBody } from '../types.js';

const memberService = new MemberService();
const toolService = new ToolService();
const assistantService = new AssistantService();

const TOOLS = [...TOOL_DEFINITIONS, SHOW_CARDS];

/** Why an answer stopped before it was finished. Anything else the model ends with is an answer. */
const CUT_SHORT: Record<string, string> = {
  refusal: "I can't help with that. Ask me about your spools, printers, prints or projects.",
  max_tokens: 'That answer got too long. Try a narrower question.',
  model_context_window_exceeded: 'That was too much to look at. Try a narrower question.',
};

/**
 * POST <chat Function URL>  {workspaceId, messages, timeZone?, viewing?}
 *
 * Answers one chat turn as NDJSON on `writer`: checks the caller may read
 * filament in the workspace they have open, the permission that also covers
 * printers, prints and projects, then lets the model call tools (at most
 * MAX_TOOL_ITERATIONS rounds), streaming what it looks at, its text and the
 * spools and projects it chooses to show. A tool may look in another workspace of theirs:
 * tool-service checks each call. Always ends with a `done` event.
 */
export const handleChat = traceAsync(logger, 'orchestrator', 'handleChat', async (
  correlationId: string,
  userId: string,
  { workspaceId, messages: history, timeZone, viewing }: ChatRequestBody,
  writer: NdjsonWriter,
): Promise<void> => {
  await memberService.assertFilamentPermission(userId, workspaceId, 'read');

  const messages = toModelHistory(history);
  // What every summary line records. Never the messages or the model's text:
  // they're the user's private conversation, and large.
  const call = { workspaceId, userId, historyMessages: history.length };
  const context = describeContext({ timeZone, viewing });
  let toolCalls = 0;
  /** In the turns before this one. */
  let hasText = false;
  /** Everything a tool told about, in the open workspace: the page only has those. */
  const found = { spools: new Set<string>(), projects: new Set<string>() };
  let cards = 0;

  /** Runs `show_cards`. What it can't show goes back to the model as an error. */
  const showCards = (input: unknown): object => {
    try {
      const chosen = chooseCards(input, found);
      writer.projects(chosen.projects);
      writer.spools(chosen.spools);
      const shown = chosen.projects.length + chosen.spools.length;
      cards += shown;
      return { shown };
    } catch (err) {
      if (isDomainError(err) && err.statusCode === 400) return { error: err.message };
      throw err;
    }
  };
  const answered = (rounds: number, stopReason: string) => {
    logger.info('Chat answered', { ...call, rounds, toolCalls, cards, stopReason });
    writer.done();
  };

  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration += 1) {
    let isFirst = true;
    const turn = await assistantService.streamTurn(messages, TOOLS, context, (delta) => {
      // What it says after looking something up is a paragraph of its own.
      writer.text(isFirst && hasText ? `\n\n${delta}` : delta);
      isFirst = false;
    });
    hasText ||= !isFirst;

    if (turn.stop_reason !== 'tool_use') {
      if (CUT_SHORT[turn.stop_reason]) writer.error(CUT_SHORT[turn.stop_reason]);
      else if (!hasText && cards === 0) writer.error('No answer came back. Try asking again.');
      return answered(iteration + 1, turn.stop_reason);
    }

    // Whole and unchanged, its thinking included: the model checks that.
    messages.push({ role: 'assistant', content: turn.content });

    const toolResults = [];
    /** Whether the answer is there and all it still did was show cards. Then it has nothing to add. */
    let isComplete = !isFirst;
    for (const block of turn.content) {
      if (block.type !== 'tool_use') continue;
      const input = block.input ?? {};
      let outcome: ToolOutcome;
      if (block.name === SHOW_CARDS.name) {
        outcome = { result: showCards(input), spoolIds: [], projectIds: [] };
        isComplete &&= !toolError(outcome).error;
      } else {
        isComplete = false;
        if (STEPS[block.name!]) writer.step(STEPS[block.name!]);
        outcome = await toolService.run(block.name!, input, { userId, openWorkspaceId: workspaceId, timeZone });
        if (outcome.workspaceId === workspaceId) {
          for (const id of outcome.spoolIds) found.spools.add(id);
          for (const id of outcome.projectIds) found.projects.add(id);
        }
      }
      toolCalls += 1;
      logger.info('Chat tool called', {
        tool: block.name,
        input,
        spools: outcome.spoolIds.length,
        projects: outcome.projectIds.length,
        round: iteration + 1,
        ...toolError(outcome),
      });
      toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(outcome.result) });
    }
    if (isComplete) return answered(iteration + 1, turn.stop_reason);

    messages.push({ role: 'user', content: toolResults });
  }

  logger.warning('Chat stopped at the tool-round limit', { ...call, rounds: MAX_TOOL_ITERATIONS, toolCalls });
  writer.error('I could not finish that in a reasonable number of steps. Try a narrower question.');
  writer.done();
});

/** The error a tool reported back to the model (input it can't use, a workspace they may not see, a missing spool), for the log line. */
function toolError({ result }: ToolOutcome): { error?: string } {
  return 'error' in result && typeof result.error === 'string' ? { error: result.error } : {};
}
