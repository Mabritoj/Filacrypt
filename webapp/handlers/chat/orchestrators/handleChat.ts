import { AssistantService } from 'assistant-service';
import { isDomainError } from 'domain-errors';
import { MemberService } from 'member-service';
import { PrintService } from 'print-service';
import { PrinterService } from 'printer-service';
import { ProjectService } from 'project-service';
import { SpoolService, type Spool } from 'spool-service';
import { UsageService } from 'usage-service';
import { WorkspaceService, WORKSPACE_DEFAULTS } from 'workspace-service';
import {
  describeHistory,
  describePrinter,
  describePrints,
  describeProject,
  describeProjectBriefly,
  includes,
  loadedIn,
  pickPrints,
} from '../util/answers.js';
import { describeContext } from '../util/context.js';
import { toModelHistory } from '../util/history.js';
import { parseNameFilter, parsePrintFilters, parseProjectId, parseSpoolFilters, parseSpoolId } from '../util/input.js';
import { MAX_TOOL_ITERATIONS, STEPS, TOOL_DEFINITIONS } from '../util/tools.js';
import type { NdjsonWriter } from '../util/stream.js';
import { logger } from '../util/logger.js';
import type { ChatRequestBody } from '../types.js';
import { traceAsync } from 'logger';

const memberService = new MemberService();
const spoolService = new SpoolService();
const printerService = new PrinterService();
const printService = new PrintService();
const projectService = new ProjectService();
const usageService = new UsageService();
const workspaceService = new WorkspaceService();
const assistantService = new AssistantService();

interface ToolOutcome {
  result: unknown;
  /** Spools to show as cards. */
  spoolIds: string[];
}

/** What a tool may look at: the workspace the person was checked for, never one the model names. */
interface Scope {
  workspaceId: string;
  timeZone: string;
}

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
 * filament in the workspace, the permission that also covers printers, prints
 * and projects, then lets the model call tools (at most MAX_TOOL_ITERATIONS
 * rounds), streaming what it looks at, its text and the spool IDs each tool
 * returns. Always ends with a `done` event.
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

  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration += 1) {
    let isFirst = true;
    const turn = await assistantService.streamTurn(messages, TOOL_DEFINITIONS, context, (delta) => {
      // What it says after looking something up is a paragraph of its own.
      writer.text(isFirst && hasText ? `\n\n${delta}` : delta);
      isFirst = false;
    });
    hasText ||= !isFirst;

    if (turn.stop_reason !== 'tool_use') {
      logger.info('Chat answered', { ...call, rounds: iteration + 1, toolCalls, stopReason: turn.stop_reason });
      if (CUT_SHORT[turn.stop_reason]) writer.error(CUT_SHORT[turn.stop_reason]);
      else if (!hasText) writer.error('No answer came back. Try asking again.');
      writer.done();
      return;
    }

    // Whole and unchanged, its thinking included: the model checks that.
    messages.push({ role: 'assistant', content: turn.content });

    const toolResults = [];
    for (const block of turn.content) {
      if (block.type !== 'tool_use') continue;
      const input = block.input ?? {};
      if (STEPS[block.name!]) writer.step(STEPS[block.name!]);
      const outcome = await tryTool(block.name!, input, { workspaceId, timeZone });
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

/** The error a tool reported back to the model (input it can't use, unknown tool, missing spool or project), for the log line. */
function toolError(outcome: ToolOutcome): { error?: string } {
  const error = (outcome.result as { error?: unknown } | null)?.error;
  return typeof error === 'string' ? { error } : {};
}

/** Runs one model tool call. Input it can't use goes back to the model as an error it can correct. */
async function tryTool(name: string, input: Record<string, unknown>, scope: Scope): Promise<ToolOutcome> {
  try {
    return Object.hasOwn(TOOLS, name) ? await TOOLS[name](input, scope) : notFound(`Unknown tool: ${name}`);
  } catch (err) {
    if (isDomainError(err) && err.statusCode === 400) return notFound(err.message);
    throw err;
  }
}

/** An error result, not a thrown error, so the model can recover from it. */
const notFound = (error: string): ToolOutcome => ({ result: { error }, spoolIds: [] });
const noSpool = (spoolId: string) => notFound(`Spool ${spoolId} not found in this workspace.`);

/** Every tool, by the name it has in TOOL_DEFINITIONS. They all only read, and only in `scope.workspaceId`. */
const TOOLS: Record<string, (input: Record<string, unknown>, scope: Scope) => Promise<ToolOutcome>> = {
  async search_spools(input, { workspaceId }) {
    const filters = parseSpoolFilters(input);
    // The threshold lives on the workspace record: read it only when needed.
    const threshold = filters.lowStockOnly ? await lowStockThresholdG(workspaceId) : undefined;
    const spools = await spoolService.searchSpools(workspaceId, filters, threshold);
    return {
      result: {
        count: spools.length,
        totalRemainingG: Math.round(spools.reduce((total, { remainingWeightG }) => total + remainingWeightG, 0)),
        spools: await withPlaces(workspaceId, spools),
      },
      spoolIds: spools.map(({ id }) => id),
    };
  },

  async get_spool_details(input, { workspaceId }) {
    const { spoolId } = parseSpoolId(input);
    const spool = await spoolService.getSpool(workspaceId, spoolId);
    if (!spool) return noSpool(spoolId);
    const { workspaceId: _workspaceId, addedBy: _addedBy, ...facts } = spool;
    return { result: (await withPlaces(workspaceId, [facts]))[0], spoolIds: [spoolId] };
  },

  async get_workspace_summary(_input, { workspaceId }) {
    const threshold = await lowStockThresholdG(workspaceId);
    return { result: await spoolService.summarizeSpools(workspaceId, threshold), spoolIds: [] };
  },

  async get_spool_history(input, { workspaceId, timeZone }) {
    const { spoolId } = parseSpoolId(input);
    // A history is stored by spool alone, so the spool has to be this workspace's first.
    const spool = await spoolService.getSpool(workspaceId, spoolId);
    if (!spool) return noSpool(spoolId);
    return { result: describeHistory(spool, await usageService.listUsageEvents(spoolId), timeZone), spoolIds: [spoolId] };
  },

  async list_printers(input, { workspaceId, timeZone }) {
    const { nameContains } = parseNameFilter(input);
    const [all, spools] = await Promise.all([printerService.listPrinters(workspaceId), spoolsById(workspaceId)]);
    const printers = all.filter(({ name }) => includes(name, nameContains));
    return {
      result: { count: printers.length, printers: printers.map((printer) => describePrinter(printer, spools, timeZone)) },
      spoolIds: nameContains ? printers.flatMap(({ slots }) => slots.map(({ spoolId }) => spoolId)) : [],
    };
  },

  async list_prints(input, { workspaceId, timeZone }) {
    const filters = parsePrintFilters(input);
    const [prints, spools] = await Promise.all([printService.listPrints(workspaceId), spoolsById(workspaceId)]);
    return { result: describePrints(pickPrints(prints, filters, timeZone), spools, timeZone), spoolIds: [] };
  },

  async list_projects(input, { workspaceId, timeZone }) {
    const { nameContains } = parseNameFilter(input);
    const [all, spools] = await Promise.all([projectService.listProjects(workspaceId), spoolsById(workspaceId)]);
    const projects = all.filter(({ name }) => includes(name, nameContains));
    return { result: { count: projects.length, projects: projects.map((project) => describeProjectBriefly(project, spools, timeZone)) }, spoolIds: [] };
  },

  async get_project(input, { workspaceId, timeZone }) {
    const { projectId } = parseProjectId(input);
    const [project, spools] = await Promise.all([projectService.getProject(workspaceId, projectId), spoolsById(workspaceId)]);
    if (!project) return notFound(`Project ${projectId} not found in this workspace.`);
    return {
      result: describeProject(project, spools, timeZone),
      spoolIds: [...new Set(project.choices.flatMap(({ spoolIds }) => spoolIds))].filter((id) => spools.has(id)),
    };
  },
};

async function spoolsById(workspaceId: string): Promise<Map<string, Spool>> {
  return new Map((await spoolService.listSpools(workspaceId)).map((spool) => [spool.id, spool]));
}

/** The spools with the printer they are in by its name. Printers are only read when one of them is loaded. */
async function withPlaces<Loadable extends Pick<Spool, 'loadedInPrinterId' | 'loadedInSlot'>>(workspaceId: string, spools: Loadable[]) {
  const printers = spools.some(({ loadedInPrinterId }) => loadedInPrinterId) ? await printerService.listPrinters(workspaceId) : [];
  return spools.map(({ loadedInPrinterId, loadedInSlot, ...spool }) => ({ ...spool, loadedIn: loadedIn({ loadedInPrinterId, loadedInSlot }, printers) }));
}

/** The workspace's low-stock threshold; the default when unset or not a number. */
async function lowStockThresholdG(workspaceId: string): Promise<number> {
  const threshold = (await workspaceService.getWorkspace(workspaceId))?.lowStockThresholdG;
  return typeof threshold === 'number' ? threshold : WORKSPACE_DEFAULTS.lowStockThresholdG;
}
