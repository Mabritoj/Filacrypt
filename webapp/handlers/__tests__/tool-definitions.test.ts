import { COLOR_FAMILIES } from 'spool-service';
import { TOOL_DEFINITIONS } from 'tool-service';
import { STEPS } from '../chat/util/rounds.js';

type Tool = { name: string; strict?: boolean; input_schema: { additionalProperties: boolean; properties?: Record<string, { enum?: unknown[] }> } };
const tools = TOOL_DEFINITIONS as unknown as Tool[];

test('exposes exactly these tools, and every one of them only reads', () => {
  const names = tools.map(({ name }) => name);
  expect(names).toEqual([
    'list_workspaces', 'search_spools', 'get_spool_details', 'get_workspace_summary', 'get_spool_history',
    'list_printers', 'list_prints', 'list_projects', 'get_project',
  ]);
  expect(names.filter((name) => !/^(search|get|list)_/.test(name))).toEqual([]);
});

test('the chat has something to say about each of them', () => {
  expect(Object.keys(STEPS).sort()).toEqual(tools.map(({ name }) => name).sort());
});

test('every tool that looks in a workspace can be given one, and never has to be', () => {
  for (const { name, input_schema } of TOOL_DEFINITIONS) {
    expect([name, 'workspaceId' in input_schema.properties]).toEqual([name, name !== 'list_workspaces']);
    expect(input_schema.required).not.toContain('workspaceId');
  }
});

// Other apps may use the same tools, and have no cards, page or chat.
test('no description is about the chat', () => {
  expect(TOOL_DEFINITIONS.filter(({ description }) => /card|chat|shown|assistant/i.test(description))).toEqual([]);
});

// No `strict: true`. Strict tool use is part of structured outputs, which Claude
// in Amazon Bedrock does not support — sending it risks a 400 on every request.
// The schemas stay closed (`additionalProperties: false`), and tool-service
// checks the input itself.
test('every tool schema is closed and none claims strict validation', () => {
  for (const tool of tools) {
    expect(tool.strict).toBeUndefined();
    expect(tool.input_schema.additionalProperties).toBe(false);
  }
});

test('the colour filter offers exactly the families spool-service can match', () => {
  expect(tools.find(({ name }) => name === 'search_spools')!.input_schema.properties!.colorFamily.enum).toEqual([...COLOR_FAMILIES]);
});
