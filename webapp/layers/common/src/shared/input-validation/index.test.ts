import { identifier, isIdentifier, moment, parseInput, text, z } from './index.js';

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
