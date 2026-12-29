import { describe, expect, it, test, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../test/msw/server';

import { fetchAuthSession } from 'aws-amplify/auth';
import {
  ApiError,
  apiFetch,
  apiFind,
  apiRequest,
  parseApiError,
  PERMISSION_DENIED_MESSAGE,
  splitError,
} from './client';
import { onSessionEnded } from './session';

const mockFetchAuthSession = vi.mocked(fetchAuthSession);

describe('apiFetch', () => {
  it('attaches the Authorization header from the current session', async () => {
    let receivedAuth: string | null = null;
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/me`, ({ request }) => {
        receivedAuth = request.headers.get('Authorization');
        return HttpResponse.json({ ok: true });
      }),
    );

    await apiFetch('/me');

    expect(receivedAuth).toBe('Bearer test-id-token');
  });

  it('sends nothing once the session has ended, and says so', async () => {
    mockFetchAuthSession.mockResolvedValue({ tokens: undefined } as never);
    const ended = vi.fn();
    const stopListening = onSessionEnded(ended);

    // Any request would fail the test: none is expected.
    await expect(apiFetch('/me')).rejects.toThrow('Your session has expired');
    expect(ended).toHaveBeenCalledTimes(1);

    stopListening();
    await expect(apiFetch('/me')).rejects.toThrow('Your session has expired');
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('does not take a lost connection for the end of the session', async () => {
    mockFetchAuthSession.mockRejectedValue(new Error('Network error'));
    const ended = vi.fn();
    const stopListening = onSessionEnded(ended);

    await expect(apiFetch('/me')).rejects.toThrow('Network error');

    expect(ended).not.toHaveBeenCalled();
    stopListening();
  });

  it('sends the request to VITE_API_URL + the given path', async () => {
    let receivedUrl = '';
    server.use(
      http.post(`${import.meta.env.VITE_API_URL}/user/setup`, ({ request }) => {
        receivedUrl = request.url;
        return HttpResponse.json({ ok: true });
      }),
    );

    await apiFetch('/user/setup', { method: 'POST', body: JSON.stringify({ a: 1 }) });

    expect(receivedUrl).toBe(`${import.meta.env.VITE_API_URL}/user/setup`);
  });

  it('does not set Content-Type header when there is no request body', async () => {
    let receivedContentType: string | null = 'not-read';
    server.use(
      http.get(`${import.meta.env.VITE_API_URL}/me`, ({ request }) => {
        receivedContentType = request.headers.get('Content-Type');
        return HttpResponse.json({ ok: true });
      }),
    );

    await apiFetch('/me');

    expect(receivedContentType).toBeNull();
  });

  it('sets Content-Type: application/json when there is a request body', async () => {
    let receivedContentType: string | null = 'not-read';
    server.use(
      http.post(`${import.meta.env.VITE_API_URL}/user/setup`, ({ request }) => {
        receivedContentType = request.headers.get('Content-Type');
        return HttpResponse.json({ ok: true });
      }),
    );

    await apiFetch('/user/setup', { method: 'POST', body: JSON.stringify({ a: 1 }) });

    expect(receivedContentType).toBe('application/json');
  });
});

describe('parseApiError', () => {
  test('returns the fixed permission-denied message for a 403, ignoring any body', async () => {
    const response = new Response(JSON.stringify({ error: { message: 'server-specific text' } }), {
      status: 403,
    });

    const error = await parseApiError(response, 'fallback');

    expect(error.message).toBe(PERMISSION_DENIED_MESSAGE);
  });

  test('uses the body error message when present on a non-403 failure', async () => {
    const response = new Response(JSON.stringify({ error: { message: 'spool not found' } }), {
      status: 404,
    });

    const error = await parseApiError(response, 'fallback');

    expect(error.message).toBe('spool not found');
  });

  test('falls back to the provided message when the body has no error.message', async () => {
    const response = new Response(JSON.stringify({}), { status: 500 });

    const error = await parseApiError(response, 'Failed to do the thing: 500');

    expect(error.message).toBe('Failed to do the thing: 500');
  });

  test('falls back to the provided message when the body is not valid JSON', async () => {
    const response = new Response('not json', { status: 500 });

    const error = await parseApiError(response, 'Failed to do the thing: 500');

    expect(error.message).toBe('Failed to do the thing: 500');
  });
});

describe('splitError', () => {
  const refused = async () => {
    const fields = [
      { field: 'name', message: "can't be blank" },
      { field: 'name', message: "isn't in the right format" },
      { field: 'slots.0', message: 'must be a number' },
    ];
    const body = { error: { code: 'VALIDATION_ERROR', message: 'All of it', fields } };
    return parseApiError(new Response(JSON.stringify(body), { status: 400 }), 'fallback');
  };

  it('has nothing to say without an error', () => {
    expect(splitError(null, ['name'])).toEqual({ fields: {} });
  });

  it('puts the first problem of each field beside it, as a sentence', async () => {
    expect(splitError(await refused(), ['name', 'slots', 'size'])).toEqual({
      fields: { name: "Can't be blank.", slots: 'Must be a number.' },
    });
  });

  it('keeps the message when it is about something the form does not show', async () => {
    expect(splitError(await refused(), ['name'])).toEqual({
      fields: { name: "Can't be blank." },
      message: 'All of it',
    });
    expect(splitError(new ApiError('Taken', 409), ['name']).message).toBe('Taken');
    expect(splitError(new Error('Offline'), ['name']).message).toBe('Offline');
  });
});

// Every hook in api/ goes through these two.
describe('apiRequest and apiFind', () => {
  const url = `${import.meta.env.VITE_API_URL}/things/1`;

  it('sends the body as JSON, with the method given', async () => {
    let sent: unknown;
    server.use(
      http.patch(url, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ thing: 'changed' });
      }),
    );

    const answer = await apiRequest('/things/1', 'change thing', {
      method: 'PATCH',
      body: { size: null },
    });

    expect(answer).toEqual({ thing: 'changed' });
    expect(sent).toEqual({ size: null });
  });

  it('has nothing to return for a 204', async () => {
    server.use(http.delete(url, () => new HttpResponse(null, { status: 204 })));

    await expect(apiRequest('/things/1', 'delete thing', { method: 'DELETE' })).resolves.toBe(
      undefined,
    );
  });

  it.each([
    ['a 403', 403, { error: { message: 'x' } }, PERMISSION_DENIED_MESSAGE],
    ["the API's own message", 400, { error: { message: 'Too big' } }, 'Too big'],
    ['what was being done, without one', 502, {}, 'Failed to load thing: 502'],
  ])('throws for %s', async (_what, status, body, message) => {
    server.use(http.get(url, () => HttpResponse.json(body, { status })));

    await expect(apiRequest('/things/1', 'load thing')).rejects.toThrow(message);
    await expect(apiFind('/things/1', 'load thing')).rejects.toThrow(message);
  });

  it('treats a 404 as an error, unless the thing may be missing', async () => {
    server.use(http.get(url, () => HttpResponse.json({}, { status: 404 })));

    await expect(apiRequest('/things/1', 'load thing')).rejects.toThrow('Failed to load thing');
    await expect(apiFind('/things/1', 'load thing')).resolves.toBeNull();
  });

  it('passes on a lost connection', async () => {
    server.use(http.get(url, () => HttpResponse.error()));

    await expect(apiFind('/things/1', 'load thing')).rejects.toThrow();
  });
});
