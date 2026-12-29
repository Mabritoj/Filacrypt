import { amount, currency, identifier, inputReader, isIdentifier, materialType, moment, parseInput, positiveAmount, temperature, text, z } from './index.js';

const schema = z.strictObject({
  name: text(5),
  count: z.int().min(1).max(16),
  grams: z.number().positive().optional(),
  word: z.enum(['slot', 'tool']),
  parts: z.array(z.strictObject({ slot: z.int() })).min(1).max(2).optional(),
  at: moment().optional(),
  id: identifier().optional(),
});
const GOOD = { name: 'MK4', count: 1, word: 'slot' };

/** The fields a 400 lists, as "field message". */
function problems(input: unknown): string[] {
  try {
    parseInput(schema, input);
  } catch (err) {
    expect(err).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    const { message, details } = err as { message: string; details: { fields: { field: string; message: string }[] } };
    const list = details.fields.map((problem) => `${problem.field} ${problem.message}`.trim());
    expect(message).toBe(list.join('; '));
    return list;
  }
  throw new Error('accepted');
}

test('returns the checked input, with outer spaces gone and moments in UTC', () => {
  expect(parseInput(schema, { ...GOOD, name: ' MK4 ', at: '2026-12-28T18:00:00+01:00' })).toEqual({
    ...GOOD,
    at: '2026-12-28T17:00:00.000Z',
  });
});

test('lists every bad field, not just the first', () => {
  expect(problems({ count: 0, word: 'drawer', extra: 1 })).toEqual([
    'name is required',
    'count must be at least 1',
    'word must be one of: slot, tool',
    "extra isn't a known field",
  ]);
});

test.each([
  [{ name: '   ' }, "name can't be blank"],
  [{ name: 'too long' }, 'name can be at most 5 characters'],
  [{ name: 4 }, 'name must be text'],
  [{ count: 17 }, 'count can be at most 16'],
  [{ count: '2' }, 'count must be a number'],
  [{ count: 1.5 }, 'count must be a whole number'],
  [{ grams: 0 }, 'grams must be above 0'],
  [{ grams: Infinity }, 'grams must be a number'],
  [{ word: undefined }, 'word is required'],
  [{ parts: [] }, 'parts must have at least 1'],
  [{ parts: [{ slot: 1 }, { slot: 1 }, { slot: 1 }] }, 'parts can have at most 2'],
  [{ parts: [{ slot: 1 }, { slot: 'x' }] }, 'parts.1.slot must be a number'],
  [{ parts: [{ slot: 1, tool: 2 }] }, "parts.0.tool isn't a known field"],
  [{ at: 'yesterday' }, 'at must be a date and time, such as 2026-12-28T17:02:11Z'],
  [{ at: '2026-12-28T17:00:00' }, 'at must be a date and time, such as 2026-12-28T17:02:11Z'],
  [{ id: 'a#b' }, "id isn't in the right format"],
])('%j: %s', (change, message) => {
  expect(problems({ ...GOOD, ...change })).toEqual([message]);
});

test('says so when the body itself is wrong', () => {
  expect(problems([])).toEqual(['must be an object']);
});

it.each([
  ['3f1c2b7e-6d0a-4c55-9a0e-6f2f2d1c9a11', true],
  ['ws-1', true],
  ['', false],
  ['a#b', false],
  ['a b', false],
  ['x'.repeat(101), false],
])('isIdentifier(%j) is %s', (value, expected) => {
  expect(isIdentifier(value)).toBe(expected);
});

test('lists at most 50 problems, and cuts the name of a long unknown field short', () => {
  const unknown = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`${'x'.repeat(200)}${i}`, 1]));
  const list = problems({ ...GOOD, ...unknown });
  expect(list).toHaveLength(50);
  expect(list[0]).toBe(`${'x'.repeat(100)} isn't a known field`);
});

test.each([
  [amount(5), [0, 5], [-0.1, 5.1, '5']],
  [positiveAmount(5), [0.1, 5], [0, 5.1]],
  [temperature(250), [-50, 250], [-51, 251]],
  [currency(), ['USD', 'EUR', 'JPY'], ['usd', 'ZZZ', 'DOLLARS', '']],
  [materialType(), ['PLA', 'PA612'], ['pla', 'P LA', '', 'X'.repeat(17)]],
])('shared field %#', (field, good, bad) => {
  good.forEach((value) => expect(parseInput(field, value)).toBe(value));
  bad.forEach((value) => expect(() => parseInput(field, value)).toThrow(expect.objectContaining({ statusCode: 400 })));
});

describe('inputReader', () => {
  const read = inputReader(
    { id: identifier(), slot: z.string().transform(Number) },
    {
      'GET /things/{id}': {},
      'PUT /things/{id}/slots/{slot}': { query: z.strictObject({ dry: z.enum(['yes']).optional() }), body: z.strictObject({ name: text(5) }) },
    },
  );
  const event = { pathParameters: { id: 'a', slot: '3' }, queryStringParameters: { dry: 'yes' }, body: '{"name":" MK4 "}' };

  test('gives the path, query and body, checked', () => {
    expect(read(event)('PUT /things/{id}/slots/{slot}')).toEqual({ path: { id: 'a', slot: 3 }, query: { dry: 'yes' }, body: { name: 'MK4' } });
  });

  test("doesn't look at a query or body that the route doesn't take", () => {
    expect(read({ ...event, body: '{not json' })('GET /things/{id}')).toEqual({ path: { id: 'a' } });
  });

  test('lists what is wrong with all three in one 400', () => {
    const bad = { pathParameters: { id: 'a#b', slot: '3' }, queryStringParameters: { dry: 'no' }, body: '{"name":""}' };
    expect(() => read(bad)('PUT /things/{id}/slots/{slot}')).toThrow("id isn't in the right format; dry must be one of: yes; name can't be blank");
    expect(() => read({})('PUT /things/{id}/slots/{slot}')).toThrow('id is required; slot is required; name is required');
  });

  test('refuses a body that is too big before reading it', () => {
    expect(() => read({ ...event, body: `{"name":"${'x'.repeat(64 * 1024)}"}` })('PUT /things/{id}/slots/{slot}')).toThrow(
      expect.objectContaining({ statusCode: 400, message: 'Request body can be at most 64 KB' }),
    );
  });

  test('a route with a name that nothing describes fails when it is loaded', () => {
    expect(() => inputReader({}, { 'GET /things/{id}': {} })).toThrow('GET /things/{id}: nothing says what id can hold');
  });
});
