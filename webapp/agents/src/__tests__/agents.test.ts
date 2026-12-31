import { AgentConnection, type Reply } from '../common/client.js';
import { PRINT_PLAN, printPlanSchema, SPOOL_CHOICE, spoolChoiceSchema } from '../common/contracts.js';
import { dataPart, readArtifact, textPart } from '../common/messages.js';
import { FAILED_TEXT } from '../common/taskExecutor.js';
import { MAX_MODEL_CALLS } from '../common/toolLoop.js';
import { sampleSpools } from '../client/sampleSpools.js';
import { NO_SPOOLS_TEXT, requiredWeight } from '../filament/agent.js';
import { closeServers, scriptedModel, startFilament, startPrintdesk, use } from './helpers.js';

afterEach(closeServers);

const inventory = dataPart({ spools: sampleSpools });
const choiceIn = (reply: Reply) => (reply.kind === 'done' ? readArtifact(reply.artifacts, SPOOL_CHOICE, spoolChoiceSchema) : undefined);
const planIn = (reply: Reply) => (reply.kind === 'done' ? readArtifact(reply.artifacts, PRINT_PLAN, printPlanSchema) : undefined);

describe('requiredWeight', () => {
  it.each([
    [50, 60], // 5% would be 2.5 g, so the 10 g minimum counts
    [200, 210],
    [240, 252],
    [241, 254], // rounded up
  ])('%s g needs %s g', (needed, required) => expect(requiredWeight(needed)).toBe(required));
});

describe('filament', () => {
  const ask = async (script: ReturnType<typeof scriptedModel>, text = '240 g in black PETG', parts = [inventory]) => {
    const agent = await AgentConnection.open({ url: await startFilament(script.model) });
    return { agent, reply: await agent.send([textPart(text), ...parts]) };
  };

  it("answers with the spool's own record", async () => {
    const script = scriptedModel(
      use('find_spools', { material: 'petg', color: 'black' }),
      use('check_weight', { spoolId: 'petg-black-full', neededG: 240 }),
      use('submit_choice', { spoolId: 'petg-black-full', neededG: 240, reason: 'It has 780 g left.' }),
    );
    const { reply } = await ask(script);

    expect(JSON.parse(script.resultAt(1)!.content as string)).toMatchObject({ total: 2, spools: [{ id: 'petg-black-full' }, { id: 'petg-black-low', loaded: true }] });
    expect(JSON.parse(script.resultAt(2)!.content as string)).toEqual({ enough: true, requiredG: 252, remainingG: 780, leftOverG: 540 });
    expect(choiceIn(reply)).toMatchObject({ found: true, neededG: 240, requiredG: 252, spool: { id: 'petg-black-full', remainingWeightG: 780, maxNozzleTempC: 250 } });
  });

  it("won't choose a spool with too little left, one that is empty, or one that doesn't exist", async () => {
    const choose = (spoolId: string) => use('submit_choice', { spoolId, neededG: 240, reason: 'x' });
    const script = scriptedModel(choose('petg-black-low'), choose('pla-gray-empty'), choose('made-up'), use('submit_choice', { neededG: 240, reason: 'Nothing fits.' }));
    const { reply } = await ask(script);

    expect([1, 2, 3].map((index) => script.resultAt(index)?.is_error)).toEqual([true, true, true]);
    expect(choiceIn(reply)).toEqual({ found: false, neededG: 240, requiredG: 252, reason: 'Nothing fits.' });
  });

  it("tells the model what it got wrong when a tool's input doesn't fit", async () => {
    const script = scriptedModel(use('check_weight', { spoolId: 'petg-orange', neededG: -5 }), use('no_such_tool', {}), use('submit_choice', { neededG: 1, reason: 'x' }));
    await ask(script);
    expect(script.resultAt(1)).toMatchObject({ is_error: true, content: expect.stringContaining('neededG') });
    expect(script.resultAt(2)).toMatchObject({ is_error: true, content: expect.stringContaining('no_such_tool') });
  });

  it('asks, waits, and carries on in the same task', async () => {
    const script = scriptedModel(use('ask_caller', { question: 'How many grams?' }), use('submit_choice', { spoolId: 'petg-orange', neededG: 100, reason: 'ok' }));
    const { agent, reply } = await ask(script, 'Which PETG?');
    expect(reply).toEqual({ kind: 'question', text: 'How many grams?' });

    const answer = await agent.send([textPart('100')]);
    expect(choiceIn(answer)?.spool?.id).toBe('petg-orange');
    // The answer is the result of the question, and everything before it is unchanged.
    expect(script.resultAt(1)).toMatchObject({ type: 'tool_result', tool_use_id: 'call-1', content: '100' });
    expect(script.seen[1]!.messages.slice(0, 1)).toEqual(script.seen[0]!.messages);
  });

  it.each([
    ['none are sent', []],
    ['they are not spools', [dataPart({ spools: [{ id: 1 }] })]],
  ])('refuses a request when %s', async (_, parts) => {
    const script = scriptedModel();
    const { reply } = await ask(script, 'Which spool?', parts);
    expect(reply).toEqual({ kind: 'failed', text: NO_SPOOLS_TEXT });
    expect(script.seen).toHaveLength(0);
  });

  it('takes far more spools than the SDK reads by default', async () => {
    const many = Array.from({ length: 2_000 }, (_, index) => ({ ...sampleSpools[0]!, id: `spool-${index}` }));
    const script = scriptedModel(use('find_spools', {}), use('submit_choice', { spoolId: 'spool-1999', neededG: 1, reason: 'ok' }));
    const { reply } = await ask(script, 'any', [dataPart({ spools: many })]);
    expect(choiceIn(reply)?.spool?.id).toBe('spool-1999');
    expect(JSON.parse(script.resultAt(1)!.content as string).spools).toHaveLength(20);
  });

  it.each(['refusal', 'max_tokens'] as const)('fails the task when the model stops with %s, without giving the reason away', async (stop) => {
    const { reply } = await ask(scriptedModel({ stop }));
    expect(reply).toEqual({ kind: 'failed', text: FAILED_TEXT });
  });

  it('gives up on a model that never finishes', async () => {
    const script = scriptedModel(...Array.from({ length: MAX_MODEL_CALLS + 5 }, () => ({ text: 'Hmm.' })));
    const { reply } = await ask(script);
    expect(reply.kind).toBe('failed');
    expect(script.seen).toHaveLength(MAX_MODEL_CALLS);
  });
});

describe('printdesk and filament together', () => {
  it('passes a question on to the person and the answer back, then finishes both tasks', async () => {
    const filament = scriptedModel(
      use('find_spools', { material: 'PETG', color: 'green' }),
      use('ask_caller', { question: 'No green PETG. Is black or orange fine?' }),
      use('submit_choice', { spoolId: 'petg-black-full', neededG: 240, reason: 'Enough left.' }),
    );
    const printdesk = scriptedModel(
      use('ask_filament', { message: '240 g, PETG, green' }),
      use('ask_user', { question: 'You have no green PETG. Black or orange?' }),
      use('ask_filament', { message: 'Black is fine' }),
      use('submit_plan', { summary: 'Yes, in black.', warnings: ['Load the spool first.'] }),
    );
    const person = await AgentConnection.open({ url: await startPrintdesk(printdesk.model, await startFilament(filament.model)) });

    const question = await person.send([textPart('Can I print this 240 g bracket in green PETG?'), inventory]);
    expect(question).toEqual({ kind: 'question', text: 'You have no green PETG. Black or orange?' });

    const plan = planIn(await person.send([textPart('Black')]));
    expect(plan).toMatchObject({ verdict: 'ready_with_warnings', warnings: ['Load the spool first.'], choice: { spool: { id: 'petg-black-full' } } });
    // The filament agent got the answer as the result of its own question, in its own task.
    expect(filament.resultAt(2)).toMatchObject({ content: 'Black is fine' });
    expect(filament.left()).toBe(0);
  });

  it("tells its model what the other agent can do, from that agent's card", async () => {
    const printdesk = scriptedModel(use('ask_user', { question: 'How heavy?' }));
    const person = await AgentConnection.open({ url: await startPrintdesk(printdesk.model, await startFilament(scriptedModel().model)) });
    await person.send([textPart('Can I print a bracket?'), inventory]);
    const tool = printdesk.seen[0]!.tools.find(({ name }) => name === 'ask_filament');
    expect(tool?.description).toContain('including a safety margin');
  });

  it("can't finish a plan before the filament agent has answered, or call one ready without a spool", async () => {
    const plan = use('submit_plan', { summary: 'Sure!', warnings: [] });
    const printdesk = scriptedModel(plan, use('ask_filament', { message: '900 g PETG' }), plan);
    const filament = scriptedModel(use('submit_choice', { neededG: 900, reason: 'No spool has that much.' }));
    const person = await AgentConnection.open({ url: await startPrintdesk(printdesk.model, await startFilament(filament.model)) });

    const reply = await person.send([textPart('900 g in PETG?'), inventory]);
    expect(printdesk.resultAt(1)?.is_error).toBe(true);
    expect(planIn(reply)?.verdict).toBe('blocked');
  });

  it('is blocked when the filament agent fails, whatever its model would have said', async () => {
    const printdesk = scriptedModel(use('ask_filament', { message: '240 g PETG' }), use('submit_plan', { summary: 'Fine', warnings: [] }));
    const person = await AgentConnection.open({ url: await startPrintdesk(printdesk.model, await startFilament(scriptedModel({ stop: 'refusal' }).model)) });
    const reply = await person.send([textPart('240 g PETG?'), inventory]);
    expect(planIn(reply)).toMatchObject({ verdict: 'blocked', summary: expect.stringContaining(FAILED_TEXT) });
    expect(printdesk.left()).toBe(1);
  });

  it("fails when the filament agent can't be reached", async () => {
    const person = await AgentConnection.open({ url: await startPrintdesk(scriptedModel().model, 'http://127.0.0.1:1/') });
    expect(await person.send([textPart('240 g PETG?'), inventory])).toEqual({ kind: 'failed', text: FAILED_TEXT });
  });
});
