/** Real agents over real HTTP, with a scripted model in place of Bedrock. */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type Anthropic from '@anthropic-ai/sdk';
import { AgentConnection } from '../common/client.js';
import type { CallModel, ModelRequest } from '../common/model.js';
import { agentCard, createAgentApp, serve } from '../common/server.js';
import { TaskExecutor, type Agent } from '../common/taskExecutor.js';
import { FILAMENT_CARD, filamentAgent } from '../filament/agent.js';
import { PRINTDESK_CARD, printdeskAgent } from '../printdesk/agent.js';

const servers: Server[] = [];
export const closeServers = () => Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));

type Step = { tool: string; input: unknown } | { text: string } | { stop: Anthropic.StopReason } | (() => Promise<Step>);
export const use = (tool: string, input: unknown): Step => ({ tool, input });

/** A model that plays `steps` in order. `seen` holds what it was shown at each one. */
export function scriptedModel(...steps: Step[]) {
  const seen: ModelRequest[] = [];
  const model: CallModel = async (request) => {
    seen.push(structuredClone(request));
    let step = steps.shift();
    if (typeof step === 'function') step = await step();
    if (!step) throw new Error('The script has no more steps');
    if ('stop' in (step as object)) return { content: [], stop_reason: (step as { stop: Anthropic.StopReason }).stop };
    const content =
      'text' in (step as object)
        ? [{ type: 'text', text: (step as { text: string }).text }]
        : [{ type: 'tool_use', id: `call-${seen.length}`, name: (step as { tool: string }).tool, input: (step as { input: unknown }).input }];
    return { content: content as Anthropic.ContentBlock[], stop_reason: 'text' in (step as object) ? 'end_turn' : 'tool_use' };
  };
  /** What the last tool call gave back, as the model saw it at step `index`. */
  const resultAt = (index: number) => {
    const last = seen[index]?.messages.at(-1)?.content;
    return Array.isArray(last) ? (last[0] as Anthropic.ToolResultBlockParam) : undefined;
  };
  return { model, seen, resultAt, left: () => steps.length };
}

async function start<Answer>(card: typeof FILAMENT_CARD, agent: Agent<Answer>): Promise<string> {
  // The card is only read once the port is known, so it can carry the right address.
  const live = agentCard(card, 'http://pending/');
  const server = await serve(createAgentApp(live, new TaskExecutor(agent)), card.name, 0);
  servers.push(server);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  live.supportedInterfaces[0]!.url = url;
  return url;
}

export const startFilament = (model: CallModel) => start(FILAMENT_CARD, filamentAgent(model));
export const startPrintdesk = (model: CallModel, filamentUrl: string) =>
  start(PRINTDESK_CARD, printdeskAgent(model, () => AgentConnection.open({ url: filamentUrl })));
