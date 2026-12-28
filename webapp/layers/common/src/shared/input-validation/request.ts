import { parseJsonBody } from 'event-utils';
import { httpError } from 'domain-errors';
import { checkInput, invalidInput, type FieldError } from './check.js';
import * as z from './schema.js';

/**
 * What a route takes besides what its path names. A route that takes no query
 * or no body doesn't look at one that is sent anyway.
 */
export interface RouteInput {
  query?: z.ZodType;
  body?: z.ZodType;
}

/** The part of an API Gateway event that comes from the caller. */
interface RequestEvent {
  pathParameters?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined>;
  body?: string;
}

/** The names in a route: `spoolId` in `GET /spools/{spoolId}`. */
type NamesIn<Route> = Route extends `${string}{${infer Name}}${infer Rest}` ? Name | NamesIn<Rest> : never;
type Output<Schema> = Schema extends z.ZodType ? z.output<Schema> : undefined;

interface Checked<Params, Route, Input extends RouteInput> {
  path: { [Name in NamesIn<Route> & keyof Params]: Output<Params[Name]> };
  query: Output<Input['query']>;
  body: Output<Input['body']>;
}

const MAX_BODY_KB = 64;

function readBody(body: string | undefined): Record<string, unknown> {
  if (body && Buffer.byteLength(body) > MAX_BODY_KB * 1024) {
    throw httpError(400, 'VALIDATION_ERROR', `Request body can be at most ${MAX_BODY_KB} KB`);
  }
  return parseJsonBody(body);
}

/**
 * Reads requests by the table of what each route takes. `params` says what a
 * name in a path can hold; `routes` what else a route takes, `{}` for nothing.
 * `reader(event)('GET /spools/{spoolId}')` gives the checked path, query and
 * body, or throws one 400 that lists everything wrong with them.
 */
export function inputReader<Params extends Record<string, z.ZodType>, Routes extends Record<string, RouteInput>>(params: Params, routes: Routes) {
  const paths = new Map(
    Object.keys(routes).map((route) => {
      const names = [...route.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      const unknown = names.filter((name) => !(name in params));
      if (unknown.length > 0) throw new Error(`${route}: nothing says what ${unknown.join(', ')} can hold`);
      const schema = z.strictObject(Object.fromEntries(names.map((name) => [name, params[name]])));
      return [route, { names, schema }];
    }),
  );

  return (event: RequestEvent) =>
    <Route extends keyof Routes & string>(route: Route): Checked<Params, Route, Routes[Route]> => {
      const { query, body } = routes[route];
      const problems: FieldError[] = [];
      const check = (schema: z.ZodType | undefined, input: () => unknown) => {
        if (!schema) return undefined;
        const result = checkInput(schema, input());
        if ('data' in result) return result.data;
        problems.push(...result.problems);
      };
      const { names, schema } = paths.get(route)!;
      const checked = {
        path: check(schema, () => Object.fromEntries(names.map((name) => [name, event.pathParameters?.[name]]))),
        query: check(query, () => event.queryStringParameters ?? {}),
        body: check(body, () => readBody(event.body)),
      };
      if (problems.length > 0) throw invalidInput(problems);
      return checked as Checked<Params, Route, Routes[Route]>;
    };
}
