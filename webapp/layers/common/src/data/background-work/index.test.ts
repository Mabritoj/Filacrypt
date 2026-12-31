import { startModelCleanup } from './index.js';

afterEach(() => jest.restoreAllMocks());

test('starts the cleanup function and doesn’t wait for it', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 202 }));
  await startModelCleanup('ws-1');
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('https://lambda.us-east-1.amazonaws.com/2015-03-31/functions/test-model-cleanup/invocations');
  expect(init).toMatchObject({ method: 'POST', body: '{"workspaceId":"ws-1"}', headers: { 'x-amz-invocation-type': 'Event' } });
});

test('fails when it can’t be started', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 403 }));
  await expect(startModelCleanup('ws-1')).rejects.toThrow('Lambda answered 403');
});
