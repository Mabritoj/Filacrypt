import { fetchAuthSession } from 'aws-amplify/auth';
import { rememberOwnRequest } from './ownRequests';

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const session = await fetchAuthSession();
  const token = session.tokens?.idToken?.toString();

  const headers = new Headers(init?.headers);
  if (init?.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${import.meta.env.VITE_API_URL}${path}`, {
    ...init,
    headers,
  });
  rememberOwnRequest(response);
  return response;
}

export const PERMISSION_DENIED_MESSAGE = "You don't have permission to do that.";

/** A failure the API answered with. `code` says which one, e.g. `SLOT_CHANGED`. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function parseApiError(response: Response, fallback: string): Promise<ApiError> {
  if (response.status === 403) {
    return new ApiError(PERMISSION_DENIED_MESSAGE, response.status);
  }
  try {
    const body = await response.json();
    return new ApiError(body.error?.message ?? fallback, response.status, body.error?.code);
  } catch {
    return new ApiError(fallback, response.status);
  }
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
