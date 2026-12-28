/**
 * Every route says what it takes (`util/inputs.ts`), and nothing is read any
 * other way. These fail when a new route forgets to, or takes a text or a list
 * of any length.
 */
import type { RouteInput } from 'input-validation';
import { filesWhere, functions, handlers } from './sources.js';

type ZodType = NonNullable<RouteInput['body']>;

const tables = functions
  .filter(({ routes }) => routes.length > 0)
  .map(({ handler, routes }) => ({
    handler,
    routes,
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- one table per handler, found by its folder
    inputs: (require(`../${handler}/util/inputs`) as { INPUTS: Record<string, RouteInput> }).INPUTS,
    sources: handlers.find(({ name }) => name === handler)!,
  }));
const all = tables.flatMap(({ inputs }) => Object.entries(inputs));

/** The parts of a Zod schema's definition that these tests look at. */
interface Definition {
  type: string;
  shape?: Record<string, ZodType>;
  catchall?: ZodType;
  element?: ZodType;
  innerType?: ZodType;
  valueType?: ZodType;
  options?: ZodType[];
  in?: ZodType;
  checks?: { _zod: { def: { check: string; maximum?: number } } }[];
}
const definitionOf = (schema: ZodType) => schema._zod.def as unknown as Definition;

/** Every schema inside a schema, with where it is. */
function parts(schema: ZodType, at: string): { at: string; schema: ZodType }[] {
  const { shape = {}, element, innerType, valueType, options = [], in: input } = definitionOf(schema);
  const inside: [string, ZodType | undefined][] = [
    ...Object.entries(shape).map(([key, part]): [string, ZodType] => [`${at}.${key}`, part]),
    ...options.map((option): [string, ZodType] => [at, option]),
    [`${at}[]`, element ?? valueType],
    [at, innerType ?? input],
  ];
  return [{ at, schema }, ...inside.flatMap(([where, part]) => (part ? parts(part, where) : []))];
}
const allParts = all.flatMap(([route, { body, query }]) => [...(body ? parts(body, `${route} body`) : []), ...(query ? parts(query, `${route} query`) : [])]);
const partsOfType = (type: string) => allParts.filter(({ schema }) => definitionOf(schema).type === type);
const where = (found: { at: string }[]) => found.map(({ at }) => at);

it.each(tables)('$handler says what each of its routes takes, and no other', ({ routes, inputs }) => {
  expect(Object.keys(inputs).sort()).toEqual([...routes].sort());
});

it('a route that changes something by a body has one described', () => {
  const missing = all.filter(([route, { body }]) => /^(POST|PUT|PATCH) /.test(route) && !body).map(([route]) => route);
  expect(all.length).toBeGreaterThan(30);
  expect(missing).toEqual([]);
});

it.each(tables)('$handler checks each route that takes something, before anything else', ({ inputs, sources }) => {
  const takesSomething = Object.entries(inputs).filter(([route, input]) => route.includes('{') || Object.keys(input).length > 0);
  expect(takesSomething.filter(([route]) => !sources.index.text.includes(`= read('${route}');`)).map(([route]) => route)).toEqual([]);
});

it.each(tables)('$handler reads the path, the query and the body nowhere else', ({ sources }) => {
  expect(filesWhere(sources.all, ({ text }) => /\.(body|pathParameters|queryStringParameters)\b.*event|event\.(body|pathParameters|queryStringParameters)|parseJsonBody/.test(text))).toEqual([]);
});

it('no object takes a field it does not know', () => {
  const objects = partsOfType('object');
  expect(objects.length).toBeGreaterThan(20);
  expect(where(objects.filter(({ schema }) => definitionOf(definitionOf(schema).catchall!).type !== 'never'))).toEqual([]);
});

it('every text, list and number has a limit', () => {
  const [texts, lists, numbers] = ['string', 'array', 'number'].map(partsOfType);
  expect([texts, lists, numbers].map((found) => found.length > 5)).toEqual([true, true, true]);

  const long = ['a', 'A', '1'].map((character) => character.repeat(5000));
  expect(where(texts.filter(({ schema }) => long.some((text) => schema.safeParse(text).success)))).toEqual([]);
  const hasMaximum = (schema: ZodType) => (definitionOf(schema).checks ?? []).some((check) => check._zod.def.check === 'max_length');
  expect(where(lists.filter(({ schema }) => !hasMaximum(schema)))).toEqual([]);
  expect(where(numbers.filter(({ schema }) => [-1e300, 1e300].some((number) => schema.safeParse(number).success)))).toEqual([]);
});
