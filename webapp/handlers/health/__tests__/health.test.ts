import fs from 'fs';
import path from 'path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { handler } from '../index.js';
import * as orchestrator from '../orchestrators/handleHealthCheck.js';

/** The sample event `sam local invoke` uses; API Gateway's request ID is "example-request-id". */
const SAMPLE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.event.json'), 'utf8')) as APIGatewayProxyEventV2;
const REQUEST_ID = SAMPLE.requestContext.requestId;
const withHeaders = (headers: Record<string, string>) => ({ ...SAMPLE, headers }) as APIGatewayProxyEventV2;

/** Every structured log line written so far. */
let logLines: () => Record<string, unknown>[];

beforeEach(() => {
  jest.restoreAllMocks();
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  logLines = () => logSpy.mock.calls.map(([line]) => JSON.parse(line as string));
});

test("returns 200 {\"status\":\"ok\"} as JSON, with API Gateway's request ID as the correlation ID", async () => {
  const result = await handler(SAMPLE);

  expect(result.statusCode).toBe(200);
  expect(JSON.parse(result.body as string)).toEqual({ status: 'ok' });
  expect(result.headers).toEqual({ 'Content-Type': 'application/json', 'X-Correlation-Id': REQUEST_ID });
});

test("ignores a caller's x-correlation-id: the backend owns the ID", async () => {
  const result = await handler(withHeaders({ 'x-correlation-id': 'chosen-by-caller' }));

  expect(result.headers!['X-Correlation-Id']).toBe(REQUEST_ID);
});

test('takes no input: a query string or a body changes nothing about the answer', async () => {
  const plain = await handler(SAMPLE);
  const sent = { ...SAMPLE, rawQueryString: 'a=1', queryStringParameters: { a: '1' }, body: '{not json' } as APIGatewayProxyEventV2;

  expect(await handler(sent)).toEqual(plain);
});

test('generates an ID for an event with no request context', async () => {
  const result = await handler({} as APIGatewayProxyEventV2);

  expect(result.statusCode).toBe(200);
  expect(result.headers!['X-Correlation-Id']).toMatch(/^[0-9a-f-]{36}$/);
});

test('logs the check, bracketed by the web and orchestrator trace lines, all under the correlation ID', async () => {
  await handler(SAMPLE);

  expect(logLines().map((line) => [line.message, line.correlationId])).toEqual([
    ['Request started', REQUEST_ID],
    ['handleHealthCheck started', REQUEST_ID],
    ['Health check OK', REQUEST_ID],
    ['handleHealthCheck finished', REQUEST_ID],
    ['Request completed', REQUEST_ID],
  ]);
  expect(logLines().at(-1)).toMatchObject({ status: 200, outcome: 'ok' });
});

test('an unexpected error becomes a generic 500, still carrying the correlation ID in the header and the log', async () => {
  jest.spyOn(orchestrator, 'handleHealthCheck').mockRejectedValue(new Error('boom'));

  const result = await handler(SAMPLE);

  expect(result.statusCode).toBe(500);
  expect(JSON.parse(result.body as string)).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Health check failed' } });
  expect(result.headers).toEqual({ 'Content-Type': 'application/json', 'X-Correlation-Id': REQUEST_ID });
  expect(logLines().filter((line) => line.phase === undefined)).toEqual([
    expect.objectContaining({ level: 'ERROR', message: 'Health check failed', error: 'boom', correlationId: REQUEST_ID }),
  ]);
  expect(logLines().at(-1)).toMatchObject({ message: 'Request completed', status: 500, outcome: 'error' });
});
