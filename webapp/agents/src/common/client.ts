/** Calling another agent over A2A: read its card, send it messages, keep track of the open task. */
import { randomUUID } from 'node:crypto';
import { TaskState, type AgentCard, type Artifact, type Part } from '@a2a-js/sdk';
import { ClientFactory, DefaultAgentCardResolver, JsonRpcTransportFactory, type Client } from '@a2a-js/sdk/client';
import { readText, userMessage } from './messages.js';

export type Reply =
  | { kind: 'question'; text: string }
  | { kind: 'done'; artifacts: Artifact[] }
  /** Rejected, failed or cancelled, with whatever the agent said about it. */
  | { kind: 'failed'; text: string };

/** Two agents deep, each with several model calls. AgentCore itself allows 15 minutes. */
const TIMEOUT_MS = 5 * 60_000;

export interface AgentAddress {
  url: string;
  /** Signs the requests, for an agent on AWS. */
  fetch?: typeof fetch;
}

/** One conversation with one agent. After a question, the next `send` answers it. */
export class AgentConnection {
  private taskId: string | undefined;

  private constructor(
    readonly card: AgentCard,
    private readonly client: Client,
    private readonly contextId: string,
  ) {}

  static async open({ url, fetch: fetchImpl = fetch }: AgentAddress, contextId: string = randomUUID()): Promise<AgentConnection> {
    const card = await new DefaultAgentCardResolver({ fetchImpl }).resolve(url);
    // The card says what the agent does, not where our signed requests and spools go: that stays the address we were given.
    const pinned = { ...card, supportedInterfaces: card.supportedInterfaces.map((entry) => ({ ...entry, url })) };
    const factory = new ClientFactory({ transports: [new JsonRpcTransportFactory({ fetchImpl })] });
    return new AgentConnection(card, await factory.createFromAgentCard(pinned), contextId);
  }

  async send(parts: Part[]): Promise<Reply> {
    const result = await this.client.sendMessage(
      {
        tenant: '',
        message: userMessage(parts, { contextId: this.contextId, taskId: this.taskId }),
        // Wait for the answer, and leave out the history: it would send our spools back.
        configuration: { acceptedOutputModes: [], taskPushNotificationConfig: undefined, historyLength: 0, returnImmediately: false },
        metadata: undefined,
      },
      { signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    if (!('status' in result)) return { kind: 'failed', text: readText(result.parts) };

    const text = readText(result.status?.message?.parts);
    const waiting = result.status?.state === TaskState.TASK_STATE_INPUT_REQUIRED;
    this.taskId = waiting ? result.id : undefined;
    if (waiting) return { kind: 'question', text };
    if (result.status?.state === TaskState.TASK_STATE_COMPLETED) return { kind: 'done', artifacts: result.artifacts };
    return { kind: 'failed', text: text || 'It stopped without saying why' };
  }
}
