import fs from 'fs';
import path from 'path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { handler } from '../index.js';
import { logger } from '../util/logger.js';
import * as orchestrator from '../orchestrators/handleHealthCheck.js';

/** The sample event `sam local invoke` uses. */
const SAMPLE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.event.json'), 'utf8')) as APIGatewayProxyEventV2;
const withHeaders = (headers: Record<string, string>) => ({ ...SAMPLE, headers }) as APIGatewayProxyEventV2;

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

test('returns 200 {"status":"ok"} with exactly one header: the correlation ID', async () => {
  const result = await handler(SAMPLE);

  expect(result.statusCode).toBe(200);
  expect(JSON.parse(result.body as string)).toEqual({ status: 'ok' });
  expect(Object.keys(result.headers!)).toEqual(['X-Correlation-Id']);
  expect(result.headers!['X-Correlation-Id']).toMatch(/^[0-9a-f-]{36}$/);
});

test('honours an incoming x-correlation-id', async () => {
  const result = await handler(withHeaders({ 'x-correlation-id': 'corr-1' }));

  expect(result.headers!['X-Correlation-Id']).toBe('corr-1');
});

test('works with an event that has no headers at all', async () => {
  const result = await handler({} as APIGatewayProxyEventV2);

  expect(result.statusCode).toBe(200);
});

test('logs one info line per check, with the correlation ID', async () => {
  const info = jest.spyOn(logger, 'info');

  await handler(withHeaders({ 'x-correlation-id': 'corr-2' }));

  expect(info.mock.calls).toEqual([['Health check OK', { correlationId: 'corr-2' }]]);
});

test('an unexpected error becomes a generic 500, still with the correlation ID', async () => {
  jest.spyOn(orchestrator, 'handleHealthCheck').mockRejectedValue(new Error('boom'));
  const error = jest.spyOn(logger, 'error');

  const result = await handler(withHeaders({ 'x-correlation-id': 'corr-3' }));

  expect(result.statusCode).toBe(500);
  expect(JSON.parse(result.body as string)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Health check failed' } });
  expect(result.headers).toEqual({ 'X-Correlation-Id': 'corr-3' });
  expect(error).toHaveBeenCalledWith('Health check failed', { correlationId: 'corr-3', error: 'boom' });
});
