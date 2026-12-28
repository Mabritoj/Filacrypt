import { sendToUser, signedHeaders } from './index.js';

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

// Made with AWS's own signer (@smithy/signature-v4) for the same request.
test('signs the way AWS does', () => {
  const headers = signedHeaders(
    { url: 'https://events.test/event', body: '{"channel":"/users/a"}', service: 'appsync', region: 'us-east-1' },
    { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'an-example-secret', sessionToken: 'an-example-token' },
    new Date('2026-12-28T12:00:00.000Z'),
  );
  expect(headers).toEqual({
    'content-type': 'application/json',
    'x-amz-date': '20261228T120000Z',
    'x-amz-security-token': 'an-example-token',
    authorization:
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261228/us-east-1/appsync/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-security-token, Signature=de89618f66363ef0f7efa57b1749b21df46485b7530d09006cf2fb58c09590c6',
  });
});
