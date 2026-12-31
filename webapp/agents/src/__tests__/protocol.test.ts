/** The raw A2A 1.0 requests, as another program would send them. */
import { sampleSpools } from '../client/sampleSpools.js';
import { publicUrl } from '../common/server.js';
import { closeServers, scriptedModel, startFilament, use } from './helpers.js';

afterEach(closeServers);

async function call(url: string, method: string, params: unknown, headers: Record<string, string> = { 'A2A-Version': '1.0' }) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return response.json();
}
const message = (text: string, more: object = {}) => ({
  message: { messageId: crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text }, { data: { spools: sampleSpools } }], ...more },
});

it('is healthy, and has a card that says it speaks 1.0', async () => {
  const url = await startFilament(scriptedModel().model);
  expect(await (await fetch(`${url}ping`)).json()).toEqual({ status: 'Healthy' });
  expect(await (await fetch(`${url}.well-known/agent-card.json`)).json()).toMatchObject({
    name: 'filament',
    supportedInterfaces: [{ url, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
    skills: [{ id: 'choose_spool' }],
  });
});

it("keeps the caller's conversation ID and answers in the 1.0 shape", async () => {
  const url = await startFilament(scriptedModel(use('submit_choice', { spoolId: 'petg-orange', neededG: 10, reason: 'ok' })).model);
  const { result } = await call(url, 'SendMessage', message('10 g PETG', { contextId: 'my-conversation' }));
  expect(result.task).toMatchObject({ contextId: 'my-conversation', status: { state: 'TASK_STATE_COMPLETED' }, artifacts: [{ name: 'spool-choice' }] });
});

it('refuses a call without the A2A-Version header, which AgentCore only passes on when told to', async () => {
  const url = await startFilament(scriptedModel().model);
  expect((await call(url, 'SendMessage', message('hi'), {})).error).toMatchObject({ code: -32009 });
});

it("doesn't know other people's tasks", async () => {
  const url = await startFilament(scriptedModel().model);
  expect((await call(url, 'GetTask', { id: crypto.randomUUID() })).error).toMatchObject({ code: -32001 });
});

it('cancels a task that is waiting for an answer, and then takes no more messages for it', async () => {
  const url = await startFilament(scriptedModel(use('ask_caller', { question: 'How heavy?' })).model);
  const { result } = await call(url, 'SendMessage', message('PETG'));
  const { id: taskId, contextId } = result.task;
  expect((await call(url, 'CancelTask', { id: taskId })).result.status.state).toBe('TASK_STATE_CANCELED');
  expect((await call(url, 'SendMessage', message('240 g', { taskId, contextId }))).error).toBeDefined();
});

it('takes one message at a time, and a cancel while it works stays a cancel', async () => {
  let answer = () => {};
  let started = () => {};
  const working = new Promise<void>((resolve) => (started = resolve));
  const script = scriptedModel(use('ask_caller', { question: 'How heavy?' }), async () => {
    started();
    await new Promise<void>((resolve) => (answer = resolve));
    return use('submit_choice', { spoolId: 'petg-orange', neededG: 10, reason: 'ok' });
  });
  const url = await startFilament(script.model);
  const { id: taskId, contextId } = (await call(url, 'SendMessage', message('PETG'))).result.task;

  const first = call(url, 'SendMessage', message('10 g', { taskId, contextId }));
  await working;
  expect((await call(url, 'SendMessage', message('No, 20 g', { taskId, contextId }))).error).toMatchObject({ code: -32004 });
  expect((await call(url, 'CancelTask', { id: taskId })).result.status.state).toBe('TASK_STATE_CANCELED');
  answer();
  await first;
  expect((await call(url, 'GetTask', { id: taskId })).result).toMatchObject({ status: { state: 'TASK_STATE_CANCELED' } });
});

describe('publicUrl', () => {
  afterEach(() => void delete process.env.AGENTCORE_RUNTIME_URL);
  it('is the address AgentCore gives, with the last slash it leaves off', () => {
    expect(publicUrl(9000)).toBe('http://localhost:9000/');
    process.env.AGENTCORE_RUNTIME_URL = 'https://example.com/runtimes/x/invocations';
    expect(publicUrl(9000)).toBe('https://example.com/runtimes/x/invocations/');
  });
});
