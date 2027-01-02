import { COLOR_FAMILIES } from 'spool-service';
import { STEPS, TOOL_DEFINITIONS } from '../util/tools.js';

type Tool = { name: string; strict?: boolean; input_schema: { additionalProperties: boolean; properties?: Record<string, { enum?: unknown[] }> } };
const tools = TOOL_DEFINITIONS as unknown as Tool[];

test('exposes exactly these tools, and every one of them only reads', () => {
  const names = tools.map(({ name }) => name);
  expect(names).toEqual([
    'search_spools', 'get_spool_details', 'get_workspace_summary', 'get_spool_history',
    'list_printers', 'list_prints', 'list_projects', 'get_project',
  ]);
  expect(names.filter((name) => !/^(search|get|list)_/.test(name))).toEqual([]);
});

test('the page has something to say about each of them', () => {
  expect(Object.keys(STEPS).sort()).toEqual(tools.map(({ name }) => name).sort());
});

test('no tool schema accepts a workspaceId parameter', () => {
  for (const tool of tools) {
    expect(Object.keys(tool.input_schema.properties ?? {})).not.toContain('workspaceId');
  }
});

// No `strict: true`. Strict tool use is part of structured outputs, which Claude
// in Amazon Bedrock does not support — sending it risks a 400 on every request.
// The schemas stay closed (`additionalProperties: false`), and the orchestrator
// defends against unexpected input on its own.
test('every tool schema is closed and none claims strict validation', () => {
  for (const tool of tools) {
    expect(tool.strict).toBeUndefined();
    expect(tool.input_schema.additionalProperties).toBe(false);
  }
});

test('the colour filter offers exactly the families spool-service can match', () => {
  expect(tools[0].input_schema.properties!.colorFamily.enum).toEqual([...COLOR_FAMILIES]);
});
