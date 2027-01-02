import { isDomainError } from 'domain-errors';
import { createLogger, traceMethods } from 'logger';
import { hasFilamentPermission, MemberService } from 'member-service';
import { PrintService } from 'print-service';
import { PrinterService } from 'printer-service';
import { ProjectService } from 'project-service';
import { SpoolService, type Spool } from 'spool-service';
import { UsageService } from 'usage-service';
import { WorkspaceService, WORKSPACE_DEFAULTS } from 'workspace-service';
import {
  byAmount,
  describeHistory,
  describePrinter,
  describePrints,
  describeProject,
  describeProjectBriefly,
  includes,
  loadedIn,
  pickPrints,
} from './answers.js';
import { parseNameFilter, parsePrintFilters, parseProjectId, parseSpoolFilters, parseSpoolId, parseWorkspace } from './input.js';

export { today } from './days.js';
export { TOOL_DEFINITIONS } from './definitions.js';
export { MATERIAL_TAGS, MATERIAL_TYPES } from './vocabularies.js';

const logger = createLogger('tool-service');

/** Who a tool is run for. Comes from whoever checked their sign-in, never from a model. */
export interface ToolCaller {
  userId: string;
  /** The workspace they have open: the one a tool looks in when the model names none. */
  openWorkspaceId: string;
  /** Where they are, for what a day is. */
  timeZone: string;
}

export interface ToolOutcome {
  /** What the model gets to see. `{error}` when the tool couldn't do it. */
  result: object;
  /** The workspace it looked in; none when it didn't get that far. */
  workspaceId?: string;
  /** The spools the result has the ID of, for someone who can show them. */
  spoolIds: string[];
  /** And the projects. */
  projectIds: string[];
}

/** Where one call may look: a workspace the person was just checked for. */
interface Scope {
  workspaceId: string;
  timeZone: string;
}

/** What a tool gives back: only the kinds of IDs it has. */
type Found = Pick<ToolOutcome, 'result'> & Partial<Omit<ToolOutcome, 'result'>>;
type Tool = (input: Record<string, unknown>, scope: Scope) => Promise<Found>;

export interface ToolServiceDeps {
  memberService?: MemberService;
  workspaceService?: WorkspaceService;
  spoolService?: SpoolService;
  printerService?: PrinterService;
  printService?: PrintService;
  projectService?: ProjectService;
  usageService?: UsageService;
}

/** An error result, not a thrown error, so the model can recover from it. */
const failed = (error: string): Found => ({ result: { error } });
const noSpool = (spoolId: string) => failed(`Spool ${spoolId} not found in this workspace.`);
/** The same for a workspace that doesn't exist, so that nobody learns which do. */
const NO_ACCESS =
  "They can't look in that workspace: they aren't in it, or don't have the Read permission there. list_workspaces has the ones they are in.";

/**
 * Runs the tools an AI model may call, whoever passes the call on. A Domain
 * Facade over the services that have the data.
 *
 * A model may name any workspace, so every call checks that the person is in it
 * with the Read permission, before anything in it is read. Every tool only reads.
 */
export class ToolService {
  private readonly members: MemberService;
  private readonly workspaces: WorkspaceService;
  private readonly spools: SpoolService;
  private readonly printers: PrinterService;
  private readonly prints: PrintService;
  private readonly projects: ProjectService;
  private readonly usage: UsageService;

  constructor({ memberService, workspaceService, spoolService, printerService, printService, projectService, usageService }: ToolServiceDeps = {}) {
    this.members = memberService ?? new MemberService();
    this.workspaces = workspaceService ?? new WorkspaceService();
    this.spools = spoolService ?? new SpoolService();
    this.printers = printerService ?? new PrinterService();
    this.prints = printService ?? new PrintService();
    this.projects = projectService ?? new ProjectService();
    this.usage = usageService ?? new UsageService();
  }

  /** Runs one call. Input it can't use, and a workspace they may not see, go back to the model as an error. */
  async run(name: string, input: Record<string, unknown>, caller: ToolCaller): Promise<ToolOutcome> {
    return { spoolIds: [], projectIds: [], ...(await this.find(name, input, caller)) };
  }

  private async find(name: string, { workspaceId: named, ...input }: Record<string, unknown>, caller: ToolCaller): Promise<Found> {
    if (name === 'list_workspaces') return this.listWorkspaces(caller);
    if (!Object.hasOwn(this.inWorkspace, name)) return failed(`Unknown tool: ${name}`);
    try {
      const { workspaceId = caller.openWorkspaceId } = parseWorkspace({ workspaceId: named });
      await this.members.assertFilamentPermission(caller.userId, workspaceId, 'read');
      return { ...(await this.inWorkspace[name](input, { workspaceId, timeZone: caller.timeZone })), workspaceId };
    } catch (err) {
      if (isDomainError(err) && err.statusCode === 400) return failed(err.message);
      if (isDomainError(err) && err.statusCode === 403) return failed(NO_ACCESS);
      throw err;
    }
  }

  private async listWorkspaces({ userId, openWorkspaceId }: ToolCaller): Promise<Found> {
    const all = await Promise.all(
      (await this.members.listWorkspaceIdsForUser(userId)).map(async (workspaceId) => {
        // The list can be a moment behind, so the membership itself decides.
        const [member, name] = await Promise.all([this.members.getMember(userId, workspaceId), this.workspaces.getWorkspaceName(workspaceId)]);
        return member && { workspaceId, name, role: member.role, isOpen: workspaceId === openWorkspaceId, mayLook: hasFilamentPermission(member, 'read') };
      }),
    );
    const workspaces = all.filter((workspace) => workspace !== null);
    return { result: { count: workspaces.length, workspaces } };
  }

  /** Every other tool, by the name it has in TOOL_DEFINITIONS. Each looks only in `scope.workspaceId`. */
  private readonly inWorkspace: Record<string, Tool> = {
    search_spools: async (input, { workspaceId }) => {
      const filters = parseSpoolFilters(input);
      // The threshold lives on the workspace record: read it only when needed.
      const threshold = filters.lowStockOnly ? await this.lowStockThresholdG(workspaceId) : undefined;
      const spools = (await this.spools.searchSpools(workspaceId, filters, threshold)).sort(byAmount(filters.lowStockOnly));
      return {
        result: {
          count: spools.length,
          totalRemainingG: Math.round(spools.reduce((total, { remainingWeightG }) => total + remainingWeightG, 0)),
          spools: await this.withPlaces(workspaceId, spools),
        },
        spoolIds: spools.map(({ id }) => id),
      };
    },

    get_spool_details: async (input, { workspaceId }) => {
      const { spoolId } = parseSpoolId(input);
      const spool = await this.spools.getSpool(workspaceId, spoolId);
      if (!spool) return noSpool(spoolId);
      const { workspaceId: _workspaceId, addedBy: _addedBy, ...facts } = spool;
      return { result: (await this.withPlaces(workspaceId, [facts]))[0], spoolIds: [spoolId] };
    },

    get_workspace_summary: async (_input, { workspaceId }) => {
      const threshold = await this.lowStockThresholdG(workspaceId);
      return { result: await this.spools.summarizeSpools(workspaceId, threshold) };
    },

    get_spool_history: async (input, { workspaceId, timeZone }) => {
      const { spoolId } = parseSpoolId(input);
      // A history is stored by spool alone, so the spool has to be this workspace's first.
      const spool = await this.spools.getSpool(workspaceId, spoolId);
      if (!spool) return noSpool(spoolId);
      return { result: describeHistory(spool, await this.usage.listUsageEvents(spoolId), timeZone), spoolIds: [spoolId] };
    },

    list_printers: async (input, { workspaceId, timeZone }) => {
      const { nameContains } = parseNameFilter(input);
      const [all, spools] = await Promise.all([this.printers.listPrinters(workspaceId), this.spoolsById(workspaceId)]);
      const printers = all.filter(({ name }) => includes(name, nameContains));
      return {
        result: { count: printers.length, printers: printers.map((printer) => describePrinter(printer, spools, timeZone)) },
        spoolIds: printers.flatMap(({ slots }) => slots.map(({ spoolId }) => spoolId)).filter((id) => spools.has(id)),
      };
    },

    list_prints: async (input, { workspaceId, timeZone }) => {
      const filters = parsePrintFilters(input);
      const [prints, spools] = await Promise.all([this.prints.listPrints(workspaceId), this.spoolsById(workspaceId)]);
      return { result: describePrints(pickPrints(prints, filters, timeZone), spools, timeZone) };
    },

    list_projects: async (input, { workspaceId, timeZone }) => {
      const { nameContains } = parseNameFilter(input);
      const [all, spools] = await Promise.all([this.projects.listProjects(workspaceId), this.spoolsById(workspaceId)]);
      const projects = all.filter(({ name }) => includes(name, nameContains));
      return {
        result: { count: projects.length, projects: projects.map((project) => describeProjectBriefly(project, spools, timeZone)) },
        projectIds: projects.map(({ id }) => id),
      };
    },

    get_project: async (input, { workspaceId, timeZone }) => {
      const { projectId } = parseProjectId(input);
      const [project, spools] = await Promise.all([this.projects.getProject(workspaceId, projectId), this.spoolsById(workspaceId)]);
      if (!project) return failed(`Project ${projectId} not found in this workspace.`);
      return {
        result: describeProject(project, spools, timeZone),
        spoolIds: [...new Set(project.choices.flatMap(({ spoolIds }) => spoolIds))].filter((id) => spools.has(id)),
        projectIds: [projectId],
      };
    },
  };

  private async spoolsById(workspaceId: string): Promise<Map<string, Spool>> {
    return new Map((await this.spools.listSpools(workspaceId)).map((spool) => [spool.id, spool]));
  }

  /** The spools with the printer they are in by its name. Printers are only read when one of them is loaded. */
  private async withPlaces<Loadable extends Pick<Spool, 'loadedInPrinterId' | 'loadedInSlot'>>(workspaceId: string, spools: Loadable[]) {
    const printers = spools.some(({ loadedInPrinterId }) => loadedInPrinterId) ? await this.printers.listPrinters(workspaceId) : [];
    return spools.map(({ loadedInPrinterId, loadedInSlot, ...spool }) => ({ ...spool, loadedIn: loadedIn({ loadedInPrinterId, loadedInSlot }, printers) }));
  }

  /** The workspace's low-stock threshold; the default when unset or not a number. */
  private async lowStockThresholdG(workspaceId: string): Promise<number> {
    const threshold = (await this.workspaces.getWorkspace(workspaceId))?.lowStockThresholdG;
    return typeof threshold === 'number' ? threshold : WORKSPACE_DEFAULTS.lowStockThresholdG;
  }
}

// Every method writes an entry and a finish line (layer "service", step "ToolService.<method>").
traceMethods(ToolService, logger, 'ToolService');
