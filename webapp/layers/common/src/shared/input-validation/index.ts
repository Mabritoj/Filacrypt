import { httpError } from 'domain-errors';
import * as z from './schema.js';

/**
 * Checking what a request sent (epic IRB-23). A service describes its input
 * once, as a Zod schema, and `parseInput` either returns the checked value or
 * throws a 400 that lists every bad field. Only this package imports Zod.
 */
export { z };

/** One problem with a request, as the client gets it. */
export interface FieldError {
  /** Where it is, e.g. `name` or `used.0.grams`; empty for the body as a whole. */
  field: string;
  message: string;
}

type Issue = z.RawIssue;

const TYPE_NAMES: Record<string, string> = {
  string: 'text',
  number: 'a number',
  int: 'a whole number',
  boolean: 'true or false',
  array: 'a list',
  object: 'an object',
  record: 'an object',
};

function limitMessage(issue: Issue & { code: 'too_small' | 'too_big' }): string {
  const small = issue.code === 'too_small';
  const limit = Number(small ? issue.minimum : issue.maximum);
  if (issue.origin === 'string') {
    return small ? (limit === 1 ? "can't be blank" : `must be at least ${limit} characters`) : `can be at most ${limit} characters`;
  }
  if (issue.origin === 'array') {
    return small ? `must have at least ${limit}` : `can have at most ${limit}`;
  }
  if (small) return issue.inclusive ? `must be at least ${limit}` : `must be above ${limit}`;
  return issue.inclusive ? `can be at most ${limit}` : `must be below ${limit}`;
}

/** Our own words for what Zod found, to follow the field's name. */
function messageFor(issue: Issue): string {
  switch (issue.code) {
    case 'invalid_type':
      return issue.input === undefined ? 'is required' : `must be ${TYPE_NAMES[issue.expected] ?? issue.expected}`;
    case 'invalid_value':
      return issue.input === undefined ? 'is required' : `must be one of: ${issue.values.map(String).join(', ')}`;
    case 'too_small':
    case 'too_big':
      return limitMessage(issue as Issue & { code: 'too_small' | 'too_big' });
    case 'invalid_format':
      return issue.format === 'datetime' ? 'must be a date and time, such as 2026-12-28T17:02:11Z' : "isn't in the right format";
    default:
      return "isn't valid";
  }
}

function fieldErrors(issues: z.Issue[]): FieldError[] {
  return issues.flatMap((issue) => {
    const path = issue.path.map(String);
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({ field: [...path, key].join('.'), message: "isn't a known field" }));
    }
    return [{ field: path.join('.'), message: issue.message }];
  });
}

/**
 * `input` as `schema` describes it, or a 400 VALIDATION_ERROR whose message
 * names every bad field and whose `fields` lists them.
 */
export function parseInput<Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> {
  const result = schema.safeParse(input, { error: messageFor });
  if (result.success) return result.data;
  const fields = fieldErrors(result.error.issues);
  const message = fields.map((problem) => `${problem.field} ${problem.message}`.trim()).join('; ');
  throw httpError(400, 'VALIDATION_ERROR', message, { fields });
}

/** Required text: outer spaces go, and it can't be blank or longer than `max`. */
export const text = (max: number) => z.string().trim().min(1).max(max);

/** An ID from a request. IDs become part of table keys, so `#`, spaces and the like are refused. */
export const identifier = () => z.string().min(1).max(100).regex(/^[\w.:-]+$/);

/** Whether `value` could be one of our IDs, for a caller that can't answer with a 400. */
export const isIdentifier = (value: string): boolean => identifier().safeParse(value).success;

const YEAR_MS = 366 * 24 * 60 * 60 * 1000;
const isPlausible = (value: string) => value >= '2000' && Date.parse(value) <= Date.now() + YEAR_MS;

/**
 * A moment from 2000 to a year from now, in ISO 8601 with a time zone. It is
 * normalized to UTC with milliseconds, so moments sort as text.
 */
export const moment = () =>
  z.iso
    .datetime({ offset: true, abort: true })
    .refine(isPlausible, { error: 'must be between the year 2000 and a year from now' })
    .transform((value) => new Date(value).toISOString());
