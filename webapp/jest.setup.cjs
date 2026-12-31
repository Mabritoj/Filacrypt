process.env.TABLE_NAME = 'test-table';
process.env.USER_POOL_ID = 'test-user-pool';
// Read lazily on first use (workspace-auth's token verifier, assistant-model's
// Bedrock client), so these only matter to tests that exercise those paths;
// setting them here keeps every test independent of the developer's shell.
process.env.COGNITO_USER_POOL_ID = 'us-east-1_test';
process.env.COGNITO_CLIENT_ID = 'test-client';
process.env.AWS_REGION = 'us-east-1';

// `awslambda` is injected by the Lambda runtime, not by any package, so it does
// not exist under Jest. handlers/chat/index.ts calls streamifyResponse at module
// load to build its `handler` export, which would throw before any test runs.
// Stub it as a pass-through so tests can call the handler with a fake stream.
globalThis.awslambda = {
  streamifyResponse: (fn) => fn,
  HttpResponseStream: { from: (stream) => stream },
};
process.env.EVENTS_URL = 'https://events.test/event';
// No test reaches the network: a live update that is sent just succeeds. The one
// exception is a server a test started itself, which is how the agents are tested.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) =>
  new URL(url).hostname === '127.0.0.1' ? realFetch(url, init) : new Response('{"successful":[{"index":0}],"failed":[]}');
