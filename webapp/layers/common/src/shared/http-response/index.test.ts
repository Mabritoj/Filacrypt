import { httpError } from 'domain-errors';
import { errorResponse, noContent, requestError, statusSummary, success } from './index.js';

const HEADERS = { 'Content-Type': 'application/json', 'X-Correlation-Id': 'req-1' };

test('success and noContent carry the correlation header, and a body says it is JSON', () => {
  expect(success(201, { id: 'a' }, 'req-1')).toEqual({ statusCode: 201, headers: HEADERS, body: '{"id":"a"}' });
  expect(noContent('req-1')).toEqual({ statusCode: 204, headers: { 'X-Correlation-Id': 'req-1' } });
});

test('requestError wraps the code, message and any details in the error envelope', () => {
  expect(requestError(404, 'NOT_FOUND', 'Nope', 'req-1')).toEqual({
    statusCode: 404,
    headers: HEADERS,
    body: '{"error":{"code":"NOT_FOUND","message":"Nope"}}',
  });
  expect(JSON.parse(requestError(400, 'X', 'Y', 'req-1', { workspaceIds: ['ws-1'] }).body!)).toEqual({
    error: { code: 'X', message: 'Y', workspaceIds: ['ws-1'] },
  });
});

test('errorResponse keeps a domain error and its details', () => {
  const response = errorResponse(httpError(409, 'TAKEN', 'Already taken', { field: 'name' }), 'Failed', 'req-1');
  expect(response.statusCode).toBe(409);
  expect(JSON.parse(response.body!)).toEqual({ error: { code: 'TAKEN', message: 'Already taken', field: 'name' } });
});

test('errorResponse hides what went wrong behind any other error', () => {
  const response = errorResponse(new Error('table filacrypt is throttled'), 'Failed to list spools', 'req-1');
  expect(response.statusCode).toBe(500);
  expect(JSON.parse(response.body!)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list spools' } });
});

test('statusSummary marks only a 5xx as an error', () => {
  expect(statusSummary({ statusCode: 404 })).toEqual({ status: 404 });
  expect(statusSummary({ statusCode: 500 })).toEqual({ status: 500, outcome: 'error' });
});
