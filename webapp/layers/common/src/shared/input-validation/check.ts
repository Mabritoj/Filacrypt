import { httpError } from 'domain-errors';
import * as z from './schema.js';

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
    case 'invalid_union':
      return Array.isArray(issue.options) ? `must be one of: ${issue.options.join(', ')}` : "isn't valid";
    default:
      return "isn't valid";
  }
}

/** Far more than an honest mistake makes. A request can be wrong in thousands of places. */
const MAX_LISTED = 50;
const MAX_FIELD_LENGTH = 100;

function fieldErrors(issues: z.Issue[]): FieldError[] {
  return issues.flatMap((issue) => {
    const problem = (path: PropertyKey[], message: string) => ({ field: path.map(String).join('.').slice(0, MAX_FIELD_LENGTH), message });
    if (issue.code === 'unrecognized_keys') return issue.keys.map((key) => problem([...issue.path, key], "isn't a known field"));
    return [problem(issue.path, issue.message)];
  });
}

/** What `schema` makes of `input`, or what is wrong with it. */
export function checkInput<Schema extends z.ZodType>(schema: Schema, input: unknown): { data: z.output<Schema> } | { problems: FieldError[] } {
  const result = schema.safeParse(input, { error: messageFor });
  return result.success ? { data: result.data } : { problems: fieldErrors(result.error.issues) };
}

/** The 400 for a request that is wrong in these places. */
export function invalidInput(problems: FieldError[]): Error {
  const fields = problems.slice(0, MAX_LISTED);
  const message = fields.map((problem) => `${problem.field} ${problem.message}`.trim()).join('; ');
  return httpError(400, 'VALIDATION_ERROR', message, { fields });
}

/**
 * `input` as `schema` describes it, or a 400 VALIDATION_ERROR whose message
 * names every bad field and whose `fields` lists them.
 */
export function parseInput<Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> {
  const result = checkInput(schema, input);
  if ('data' in result) return result.data;
  throw invalidInput(result.problems);
}
