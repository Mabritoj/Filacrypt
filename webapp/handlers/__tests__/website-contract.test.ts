/**
 * The website and the backend share no code, so what they must agree on is
 * written down twice. These tests fail when one copy changes without the other.
 */
import fs from 'fs';
import path from 'path';
import { MATCH_STATUSES } from 'connection-service';
import { errorResponse } from 'http-response';
import { invalidInput, LIMITS, parseInput } from 'input-validation';
import { CHECK_REASONS, NOTIFICATION_KINDS } from 'notification-service';
import { PRINT_FLAGS, PRINT_OUTCOMES } from 'print-service';
import { SPOOL_STATUSES, newSpoolSchema, spoolChangeSchema } from 'spool-service';
import { preferencesSchema } from 'user-service';
import { CHAT_LIMITS } from '../chat/util/input.js';
import { MATERIAL_TAGS, MATERIAL_TYPES } from 'tool-service';
import { WEBAPP } from './sources.js';

const website = (file: string) => fs.readFileSync(path.join(WEBAPP, 'website', 'src', file), 'utf8');
const strings = (text: string) => [...text.matchAll(/'([^'\n]+)'/g)].map((match) => match[1]);

const vocabularies = website('api/types/openPrintTag.ts').replace(/\/\*[^]*?\*\/|\/\/.*$/gm, '');
const spoolTypes = website('api/types/spool.ts');

/** The strings in `export const NAME = [...]`. */
const list = (name: string) => strings(new RegExp(`export const ${name} = \\[(.*?)\\]`, 's').exec(vocabularies)![1]);

/** An interface's fields with their types: `[name, type, optional]`. */
const fieldsOf = (source: string, name: string) =>
  [...new RegExp(`export interface ${name} \\{(.*?)^\\}`, 'ms').exec(source)![1].matchAll(/^ {2}(\w+)(\??): (.+);$/gm)].map(
    ([, field, optional, type]) => ({ field, type, optional: optional === '?' }),
  );

describe('what the assistant can filter by', () => {
  it.each([
    ['material types', MATERIAL_TYPES, list('MATERIAL_TYPES')],
    ['material tags', MATERIAL_TAGS, list('MATERIAL_TAGS')],
    ['spool statuses', SPOOL_STATUSES, strings(/type SpoolStatus = (.*?);/s.exec(spoolTypes)![1])],
  ])('%s are the ones the website saves', (_what, backend, frontend) => {
    expect(frontend.length).toBeGreaterThan(0);
    expect([...backend].sort()).toEqual([...frontend].sort());
  });
});

it.each([
  ['PrintOutcome', 'print', PRINT_OUTCOMES],
  ['PrintFlag', 'print', PRINT_FLAGS],
  ['MatchStatus', 'connection', MATCH_STATUSES],
  ['NotificationKind', 'notification', NOTIFICATION_KINDS],
  ['CheckReason', 'notification', CHECK_REASONS],
])('%s has the same values on both sides', (name, file, backend) => {
  const union = new RegExp(`export type ${name} =(.*?);`, 's').exec(website(`api/types/${file}.ts`))![1];
  expect(strings(union).sort()).toEqual([...backend].sort());
});

it('the assistant stream has the same events on both sides', () => {
  const union = (source: string) => /export type ChatEvent =(.*?);\n\n/s.exec(source)![1].replace(/\s+/g, ' ').replace(/; }/g, ' }');
  expect(union(website('features/chat/useChatStream.ts'))).toBe(
    union(fs.readFileSync(path.join(WEBAPP, 'handlers', 'chat', 'util', 'stream.ts'), 'utf8')),
  );
});

it('the website sends no more of a conversation than the assistant takes, as the API docs say', () => {
  const { messages, question, answer } = CHAT_LIMITS;
  expect(website('features/chat/useChatStream.ts')).toContain(
    `export const CHAT_LIMITS = { messages: ${messages}, question: ${question}, answer: ${answer} };`,
  );
  const [ask, reply] = [question, answer].map((limit) => limit.toLocaleString('en-US'));
  expect(fs.readFileSync(path.join(WEBAPP, 'docs', 'api.md'), 'utf8')).toContain(
    `at most ${messages} messages, each question up to ${ask} characters and each answer up to ${reply}`,
  );
});

it('live updates say the same on both sides', () => {
  const union = (source: string) => /export type Change =(.*?);\n\n/s.exec(source)![1];
  const backend = fs.readFileSync(path.join(WEBAPP, 'layers', 'common', 'src', 'domain', 'live-update-service', 'index.ts'), 'utf8');
  expect(union(website('api/types/liveUpdate.ts'))).toBe(union(backend));
});

describe("the website's spool", () => {
  const SERVER_OWNED = ['id', 'workspaceId', 'addedBy', 'createdAt', 'updatedAt', 'loadedInPrinterId', 'loadedInSlot'];
  const fields = fieldsOf(spoolTypes, 'Spool').filter(({ field }) => !SERVER_OWNED.includes(field));
  /** The text fields that don't take just any text. */
  const EXAMPLES: Record<string, unknown> = { materialType: 'PLA', colorHex: '#cf9161', purchaseCurrency: 'USD' };
  const TAG = { uid: 'E0', standard: 'ISO15693', writeProtection: 'no', healthy: true };
  const example = (field: string, type: string): unknown => {
    if (field in EXAMPLES) return EXAMPLES[field];
    if (field.endsWith('At')) return '2026-12-28T17:00:00.000Z';
    if (type === 'number') return 1;
    if (type === 'SpoolStatus') return 'stored';
    if (type === 'SpoolNfcTagStatus') return TAG;
    return type.endsWith('[]') ? ['matte'] : 'text';
  };
  const spool = Object.fromEntries(fields.map(({ field, type }) => [field, example(field, type)]));

  it('can be created with every one of its fields', () => {
    expect(fields.length).toBeGreaterThan(40);
    expect(parseInput(newSpoolSchema, spool)).toEqual(spool);
  });

  it('can have every field changed, and every optional one cleared, except its tag', () => {
    const { tag: _tag, ...changes } = spool;
    expect(parseInput(spoolChangeSchema, changes).updates).toEqual(changes);

    const cleared = Object.fromEntries(fields.filter(({ field, optional }) => optional && field !== 'tag').map(({ field }) => [field, null]));
    expect(parseInput(spoolChangeSchema, cleared).updates).toEqual(cleared);
  });
});

it("the website's preferences can all be saved, with every value it offers", () => {
  const preferences = fieldsOf(website('api/types/user.ts'), 'UserPreferences');
  expect(preferences.map(({ field }) => field)).toContain('materialOrder');

  for (const { field, type } of preferences) {
    const values = type.endsWith('[]') ? [['PLA']] : type === 'string' ? ['USD'] : strings(type);
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) {
      const change = { preferences: { [field]: value } };
      expect(parseInput(preferencesSchema, change)).toEqual(change);
    }
  }
});

it('the website reads what a refused request says is wrong from where it is', () => {
  const { error } = JSON.parse(errorResponse(invalidInput([{ field: 'name', message: 'is required' }]), '', '').body!);
  const client = website('api/client.ts');
  expect(fieldsOf(client, 'ErrorBody').map(({ field }) => field).sort()).toEqual(Object.keys(error).sort());
  expect(fieldsOf(client, 'FieldProblem').map(({ field }) => field)).toEqual(Object.keys(error.fields[0]));
});

it("the website's forms have the same limits as the backend", () => {
  const list = /export const LIMITS = \{.*?\n\};/s;
  const backend = fs.readFileSync(path.join(WEBAPP, 'layers', 'common', 'src', 'shared', 'input-validation', 'limits.ts'), 'utf8');
  expect(Object.keys(LIMITS).length).toBeGreaterThan(20);
  expect(list.exec(website('utils/limits.ts'))![0]).toBe(list.exec(backend)![0]);
});
