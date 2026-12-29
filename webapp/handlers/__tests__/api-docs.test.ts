/**
 * openapi.yaml and docs/api.md are written by hand. These tests fail when the
 * code has a route, an error code, a field or a limit that they leave out, or the
 * other way round.
 */
import fs from 'fs';
import path from 'path';
import { parseInput } from 'input-validation';
import { inviteSchema } from 'member-service';
import { printerUpdateSchema } from 'printer-service';
import { newSpoolSchema, spoolChangeSchema } from 'spool-service';
import { setupSchema } from 'user-service';
import { workspaceSettingsSchema } from 'workspace-service';
import { WEBAPP, functions, handlers, packages } from './sources.js';

const read = (file: string) => fs.readFileSync(path.join(WEBAPP, file), 'utf8');
const openapi = read('openapi.yaml');
const guide = read(path.join('docs', 'api.md'));

const routes = functions.flatMap((fn) => fn.routes).sort();

it('openapi.yaml has exactly the routes template.yaml has', () => {
  const paths = /^paths:\n([^]*?)^\w/m.exec(openapi)![1];
  const documented = paths.split(/^ {2}(?=\/)/m).flatMap((block) => {
    const [url] = block.split(':\n', 1);
    return [...block.matchAll(/^ {4}(get|post|put|patch|delete):$/gm)].map(([, method]) => `${method.toUpperCase()} ${url}`);
  });
  expect(documented.sort()).toEqual(routes);
});

it('docs/api.md has a section for exactly those routes, and for the chat', () => {
  const sections = [...guide.matchAll(/^### `([A-Z]+ \/.*)`$/gm)].map((match) => match[1]);
  expect(sections.sort()).toEqual([...routes, 'POST /chat'].sort());
});

it('both list exactly the error codes a client can get', () => {
  const sources = [...handlers.flatMap(({ all }) => all), ...packages.flatMap((pkg) => pkg.sources)];
  const used = sources.flatMap(({ text }) => [...text.matchAll(/(?:httpError|requestError)\(\s*\d{3},\s*'([A-Z_]+)'/g)].map((match) => match[1]));
  // Only the chat raises it, and answers it with a message in its stream.
  const codes = [...new Set([...used, 'INTERNAL_ERROR'])].filter((code) => code !== 'FORBIDDEN').sort();
  const listed = (text: string) => [...new Set([...text.matchAll(/`([A-Z]+_[A-Z_]+)`/g)].map((match) => match[1]))].sort();

  expect(codes).toContain('RESOLUTION_REQUIRED');
  expect(listed(/Machine-readable:[^.]*\./.exec(openapi)![0])).toEqual(codes);
  expect(listed(/^`code` is one of:.*$/m.exec(guide)![0])).toEqual(codes);
});

/** What openapi.yaml says about each field of a flat schema. */
function documented(schema: string): { field: string; rules: Record<string, string> }[] {
  const block = new RegExp(`^ {4}${schema}:\\n([^]*?)^(?: {4}\\w| {0,3}\\S)`, 'm').exec(openapi)![1];
  return block
    .split(/^ {8}(?=\w+:\n)/m)
    .slice(1)
    .map((text) => ({
      field: /^\w+/.exec(text)![0],
      rules: Object.fromEntries([...text.matchAll(/^ {10}(\w+): (.+)$/gm)].map(([, name, value]) => [name, value.replace(/^'|'$/g, '')])),
    }));
}

/** The flat schemas whose limits a client can read, with the input they describe. */
const INPUTS: [string, Parameters<typeof parseInput>[0]][] = [
  ['SpoolFields', spoolChangeSchema],
  ['UpdateWorkspaceInput', workspaceSettingsSchema],
  ['SetupProfileInput', setupSchema],
  ['InviteMemberInput', inviteSchema],
  ['PrinterFields', printerUpdateSchema],
  ['SpoolNfcTagStatus', newSpoolSchema],
];

/** The fields of a Zod object, which is inside `in` when its output is transformed. */
interface Described {
  shape: Record<string, { unwrap(): Described }>;
  in?: Described;
}

describe.each(INPUTS)('openapi.yaml on %s', (name, schema) => {
  const fields = documented(name);
  /** What is wrong with a value for a field, if anything. Whatever else is missing doesn't matter. */
  const problem = (field: string, value: unknown) => {
    const inTag = name === 'SpoolNfcTagStatus';
    try {
      parseInput(schema, inTag ? { tag: { [field]: value } } : { [field]: value });
    } catch (err) {
      const { fields: problems } = (err as { details: { fields: { field: string; message: string }[] } }).details;
      return problems.find((found) => found.field.split('.')[inTag ? 1 : 0] === field)?.message;
    }
  };

  it.each(fields)('says what $field can hold', ({ field, rules }) => {
    const { type, minimum, maximum, exclusiveMinimum, minLength, maxLength, maxItems, pattern } = rules;
    if (type === 'number' || type === 'integer') {
      const step = type === 'integer' ? 1 : 0.01;
      expect(problem(field, Number(minimum))).toBe(exclusiveMinimum ? `must be above ${minimum}` : undefined);
      expect(problem(field, Number(minimum) - step)).toBeDefined();
      if (name === 'SpoolNfcTagStatus') return;
      expect(problem(field, Number(maximum))).toBeUndefined();
      expect(problem(field, Number(maximum) + step)).toBe(`can be at most ${maximum}`);
    } else if (type === 'array') {
      expect(problem(field, Array(Number(maxItems)).fill('matte'))).toBeUndefined();
      expect(problem(field, Array(Number(maxItems) + 1).fill('matte'))).toBe(`can have at most ${maxItems}`);
    } else if (type === 'boolean') {
      expect(problem(field, 'yes')).toBe('must be true or false');
    } else if (rules.enum) {
      const words = rules.enum.slice(1, -1).split(', ');
      expect(problem(field, 'x')).toBe(`must be one of: ${words.join(', ')}`);
    } else if (rules.format === 'date-time') {
      expect(problem(field, 'x')).toMatch(/^must be a date and time/);
    } else if (rules.format === 'email') {
      expect(problem(field, 'x'.repeat(Number(maxLength) + 1))).toBe(`can be at most ${maxLength} characters`);
    } else if (maxLength) {
      expect(problem(field, 'x'.repeat(Number(maxLength)))).toBeUndefined();
      expect(problem(field, 'x'.repeat(Number(maxLength) + 1))).toBe(`can be at most ${maxLength} characters`);
      expect(problem(field, 'x'.repeat(Number(minLength ?? 0)))).toBeUndefined();
      if (minLength) expect(problem(field, 'x'.repeat(Number(minLength) - 1))).toBeDefined();
    } else if (pattern) {
      for (const text of ['PLA', '#cf9161', 'red', 'a b', 'x'.repeat(200)]) {
        expect([text, problem(field, text) === undefined]).toEqual([text, new RegExp(pattern).test(text)]);
      }
    } else {
      // The only one that is neither: a list of codes too long to write down.
      expect(field).toBe('purchaseCurrency');
    }
  });

  it('lists every field, and no other', () => {
    const described = schema as unknown as Described;
    const { shape } = described.in ?? described;
    const known = Object.keys(name === 'SpoolNfcTagStatus' ? shape.tag.unwrap().shape : shape);
    // In UpdateSpoolInput: it says what to expect, not what to save.
    expect(fields.map(({ field }) => field).sort()).toEqual(known.filter((field) => field !== 'expectedRemainingWeightG').sort());
  });
});
