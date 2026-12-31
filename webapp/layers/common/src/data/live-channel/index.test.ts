import { sendToUser } from './index.js';

const answer = (status: number, body: unknown) => jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

afterEach(() => jest.restoreAllMocks());

test('sends one event to the person’s own channel, signed by the function', async () => {
  const fetch = answer(200, { successful: [{ index: 0 }], failed: [] });

  await sendToUser('user-1', { type: 'spool.changed' });

  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('https://events.test/event');
  expect(init?.method).toBe('POST');
  expect(JSON.parse(init?.body as string)).toEqual({ channel: '/users/user-1', events: ['{"type":"spool.changed"}'] });
  expect((init?.headers as Record<string, string>).authorization).toMatch(
    /^AWS4-HMAC-SHA256 Credential=[\w-]*\/\d{8}\/[\w-]+\/appsync\/aws4_request, SignedHeaders=content-type;host;x-amz-date(;x-amz-security-token)?, Signature=[0-9a-f]{64}$/,
  );
});

test('fails when AppSync refuses the request or the event', async () => {
  answer(403, {});
  await expect(sendToUser('user-1', {})).rejects.toThrow('AppSync answered 403');
  answer(200, { failed: [{ index: 0, code: 400, message: 'Too big' }] });
  await expect(sendToUser('user-1', {})).rejects.toThrow('AppSync refused the message: Too big');
});
