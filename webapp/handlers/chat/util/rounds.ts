import type { Step } from './stream.js';

/** How often the model may ask for tools before it has to have an answer. */
export const MAX_TOOL_ITERATIONS = 8;

/** What the page says is being looked at while a tool runs. */
export const STEPS: Record<string, Step> = {
  list_workspaces: 'workspaces',
  search_spools: 'spools',
  get_spool_details: 'spools',
  get_workspace_summary: 'spools',
  get_spool_history: 'history',
  list_printers: 'printers',
  list_prints: 'prints',
  list_projects: 'projects',
  get_project: 'projects',
};
