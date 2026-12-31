import { runtimeUrl, signingFetch } from '../common/agentCore.js';

const ARN = 'arn:aws:bedrock-agentcore:us-east-1:123456789012:runtime/filacrypt_filament-abc';
const sessionId = '0b0e7c1e-6a0a-4f6e-9d59-1f1f7a9f3c11';
const credentials = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret', sessionToken: 'token' };
const statuses = (...codes: number[]) => jest.fn(async (..._: Parameters<typeof fetch>) => new Response('{}', { status: codes.shift() ?? 200 }));
const sign = (send: typeof fetch) => signingFetch({ region: 'us-east-1', sessionId, credentials, send, retryDelaysMs: [1, 1] });

it("puts the whole ARN in one part of the address, and refuses what isn't a runtime", () => {
  expect(runtimeUrl(ARN)).toBe(
    'https://bedrock-agentcore.us-east-1.amazonaws.com/runtimes/arn%3Aaws%3Abedrock-agentcore%3Aus-east-1%3A123456789012%3Aruntime%2Ffilacrypt_filament-abc/invocations/',
  );
  expect(() => runtimeUrl('arn:aws:s3:::bucket')).toThrow();
});

it('signs the session and version headers, and keeps the body as it was', async () => {
  const send = statuses(200);
  await sign(send)(runtimeUrl(ARN), { method: 'POST', headers: { 'A2A-Version': '1.0', 'Content-Type': 'application/json' }, body: '{"a":1}' });
  const init = send.mock.calls[0]![1]!;
  const headers = new Headers(init.headers);
  expect(init.body).toBe('{"a":1}');
  expect(headers.get('x-amzn-bedrock-agentcore-runtime-session-id')).toBe(sessionId);
  expect(headers.get('authorization')).toMatch(/Credential=AKIDEXAMPLE\/\d{8}\/us-east-1\/bedrock-agentcore\/aws4_request/);
  expect(headers.get('authorization')).toMatch(/SignedHeaders=[^,]*a2a-version[^,]*x-amzn-bedrock-agentcore-runtime-session-id/);
});

// The signature AWS's own Python library (botocore) makes of the same request.
it('signs like AWS does', async () => {
  jest.useFakeTimers({ now: new Date('2026-12-31T04:00:00Z'), doNotFake: ['nextTick'] });
  const send = statuses(200);
  await sign(send)(runtimeUrl(ARN), { method: 'POST', headers: { 'A2A-Version': '1.0', 'Content-Type': 'application/json' }, body: '{"a":1}' });
  jest.useRealTimers();
  expect(new Headers(send.mock.calls[0]![1]!.headers).get('authorization')).toMatch(/Signature=8ee21c937dd58e17dfb9d1991d11cab307ee684bdf67cfe3eeb8f25fb92cf169$/);
});

it('tries again while the session is starting, but not for ever', async () => {
  const recovers = statuses(409, 200);
  expect((await sign(recovers)(runtimeUrl(ARN))).status).toBe(200);
  const neverReady = statuses(409, 409, 409, 409);
  expect((await sign(neverReady)(runtimeUrl(ARN))).status).toBe(409);
  expect(neverReady).toHaveBeenCalledTimes(3);
});
