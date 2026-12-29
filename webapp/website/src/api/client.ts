import { rememberOwnRequest } from './ownRequests';
import { getIdToken } from './session';

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const token = await getIdToken();

  const headers = new Headers(init?.headers);
  if (init?.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${import.meta.env.VITE_API_URL}${path}`, {
    ...init,
    headers,
  });
  rememberOwnRequest(response);
  return response;
}

export const PERMISSION_DENIED_MESSAGE = "You don't have permission to do that.";

/** Something wrong with one part of what was sent. */
export interface FieldProblem {
  /** Where, e.g. `name` or `tags.0`. */
  field: string;
  /** What, to follow the field's name, e.g. "can't be blank". */
  message: string;
}

/** The `error` in the body of a failure. */
export interface ErrorBody {
  code?: string;
  message?: string;
  fields?: FieldProblem[];
}

/** A failure the API answered with. `code` says which one, e.g. `SLOT_CHANGED`. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  /** What was wrong with the request, when that's why it failed. */
  readonly fields: FieldProblem[];

  constructor(message: string, status: number, code?: string, fields: FieldProblem[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export async function parseApiError(response: Response, fallback: string): Promise<ApiError> {
  if (response.status === 403) {
    return new ApiError(PERMISSION_DENIED_MESSAGE, response.status);
  }
  try {
    const body = await response.json();
    const { message, code, fields }: ErrorBody = body.error ?? {};
    return new ApiError(message ?? fallback, response.status, code, fields);
  } catch {
    return new ApiError(fallback, response.status);
  }
}

/**
 * A failed save, split over its form: what's wrong with each field the form
 * shows, to put beside it, and a message for anything else.
 */
export function splitError<Field extends string>(
  error: Error | null,
  shown: readonly Field[],
): { fields: Partial<Record<Field, string>>; message?: string } {
  const problems = error instanceof ApiError ? error.fields : [];
  const fields: Partial<Record<Field, string>> = {};
  let hidden = problems.length === 0;
  for (const { field, message } of problems) {
    const place = shown.find((name) => name === field.split('.')[0]);
    if (place) fields[place] ??= `${message[0].toUpperCase()}${message.slice(1)}.`;
    else hidden = true;
  }
  return { fields, message: hidden ? error?.message : undefined };
}

interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Sent as JSON. */
  body?: unknown;
}

function send(path: string, { method, body }: ApiRequest): Promise<Response> {
  return apiFetch(path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function read<T>(response: Response, action: string): Promise<T> {
  if (!response.ok) {
    throw await parseApiError(response, `Failed to ${action}: ${response.status}`);
  }
  // Deletes answer 204, with nothing to parse.
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/**
 * Calls the API and returns its JSON. A failure throws the API's own message,
 * or "Failed to {action}" when it sent none.
 */
export async function apiRequest<T = void>(
  path: string,
  action: string,
  request: ApiRequest = {},
): Promise<T> {
  return read<T>(await send(path, request), action);
}

/** The same, for reading something that may not exist: a 404 is `null`, not an error. */
export async function apiFind<T>(path: string, action: string): Promise<T | null> {
  const response = await send(path, {});
  return response.status === 404 ? null : read<T>(response, action);
}
