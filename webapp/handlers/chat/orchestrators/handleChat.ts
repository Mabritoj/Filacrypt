import { AssistantService } from 'assistant-service';
import { isDomainError } from 'domain-errors';
import { MemberService } from 'member-service';
import { SpoolService } from 'spool-service';
import { WorkspaceService, WORKSPACE_DEFAULTS } from 'workspace-service';
import { toModelHistory } from '../util/history.js';
import { parseSpoolFilters, parseSpoolId } from '../util/input.js';
import { MAX_TOOL_ITERATIONS, TOOL_DEFINITIONS } from '../util/tools.js';
import type { NdjsonWriter } from '../util/stream.js';
import { logger } from '../util/logger.js';
import type { ChatMessage } from '../types.js';
import { traceAsync } from 'logger';

const memberService = new MemberService();
const spoolService = new SpoolService();
const workspaceService = new WorkspaceService();
const assistantService = new AssistantService();

interface ToolOutcome {
  result: unknown;
  spoolIds: string[];
}

/**
 * POST <chat Function URL>  {workspaceId, messages}
 *
 * Answers one chat turn as NDJSON on `writer`: checks the caller may read
 * filament in the workspace, then lets the model call inventory tools (at most
 * MAX_TOOL_ITERATIONS rounds), streaming its text and the spool IDs each tool
 * returns. Always ends with a `done` event.
 */
export const handleChat = traceAsync(logger, 'orchestrator', 'handleChat', async (
  correlationId: string,
  userId: string,
  workspaceId: string,
  history: ChatMessage[],
  writer: NdjsonWriter,
): Promise<void> => {
  await memberService.assertFilamentPermission(userId, workspaceId, 'read');

  const messages = toModelHistory(history);
  // What every summary line records. Never the messages or the model's text:
  // they're the user's private conversation, and large.
  const call = { workspaceId, userId, historyMessages: history.length };
  let toolCalls = 0;

  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration += 1) {
    const turn = await assistantService.streamTurn(messages, TOOL_DEFINITIONS, (delta) => writer.text(delta));

    if (turn.stop_reason !== 'tool_use') {
      logger.info('Chat answered', { ...call, rounds: iteration + 1, toolCalls, stopReason: turn.stop_reason });
      writer.done();
      return;
    }

    messages.push({ role: 'assistant', content: turn.content });

    const toolResults = [];
    for (const block of turn.content) {
      if (block.type !== 'tool_use') continue;
      const input = block.input ?? {};
      const outcome = await tryTool(block.name!, input, workspaceId);
      toolCalls += 1;
      logger.info('Chat tool called', {
        tool: block.name,
        input,
        spools: outcome.spoolIds.length,
        round: iteration + 1,
        ...toolError(outcome),
      });
      writer.spools(outcome.spoolIds);
      toolResults.push({
        type: 'tool_result',
        tool_use_id: block.id,
        content: JSON.stringify(outcome.result),
      });
    }

    messages.push({ role: 'user', content: toolResults });
  }

  logger.warning('Chat stopped at the tool-round limit', { ...call, rounds: MAX_TOOL_ITERATIONS, toolCalls });
  writer.error('I could not finish that in a reasonable number of steps. Try a narrower question.');
  writer.done();
});

/** The error a tool reported back to the model (input it can't use, unknown tool, missing spool), for the log line. */
function toolError(outcome: ToolOutcome): { error?: string } {
  const error = (outcome.result as { error?: unknown } | null)?.error;
  return typeof error === 'string' ? { error } : {};
}

/** Runs one model tool call. Input it can't use goes back to the model as an error it can correct. */
async function tryTool(name: string, input: Record<string, unknown>, workspaceId: string): Promise<ToolOutcome> {
  try {
    return await runTool(name, input, workspaceId);
  } catch (err) {
    if (isDomainError(err) && err.statusCode === 400) return { result: { error: err.message }, spoolIds: [] };
    throw err;
  }
}

/**
 * `workspaceId` is always the membership-checked request value, never the
 * model's. An unknown tool or a missing spool is an error result, not a thrown
 * error, so the model can recover from it.
 */
async function runTool(name: string, input: Record<string, unknown>, workspaceId: string): Promise<ToolOutcome> {
  if (name === 'search_spools') {
    const filters = parseSpoolFilters(input);
    // The threshold lives on the workspace record: read it only when needed.
    const threshold = filters.lowStockOnly ? await lowStockThresholdG(workspaceId) : undefined;
    const spools = await spoolService.searchSpools(workspaceId, filters, threshold);
    return { result: spools, spoolIds: spools.map((s) => s.id) };
  }

  if (name === 'get_spool_details') {
    const spoolId = parseSpoolId(input);
    const spool = await spoolService.getSpool(workspaceId, spoolId);
    if (!spool) {
      return { result: { error: `Spool ${spoolId} not found in this workspace.` }, spoolIds: [] };
    }
    return { result: spool, spoolIds: [spool.id] };
  }

  if (name === 'get_workspace_summary') {
    const threshold = await lowStockThresholdG(workspaceId);
    return { result: await spoolService.summarizeSpools(workspaceId, threshold), spoolIds: [] };
  }

  return { result: { error: `Unknown tool: ${name}` }, spoolIds: [] };
}

/** The workspace's low-stock threshold; the default when unset or not a number. */
async function lowStockThresholdG(workspaceId: string): Promise<number> {
  const threshold = (await workspaceService.getWorkspace(workspaceId))?.lowStockThresholdG;
  return typeof threshold === 'number' ? threshold : WORKSPACE_DEFAULTS.lowStockThresholdG;
}
