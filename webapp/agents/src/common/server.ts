/**
 * An agent as a web server, in the shape AgentCore Runtime expects of an A2A
 * container: port 9000, `POST /` for the protocol, the agent card at its
 * well-known address, and `GET /ping`.
 */
import type { Server } from 'node:http';
import { AGENT_CARD_PATH, A2A_PROTOCOL_VERSION, type AgentCard, type AgentSkill, type SendMessageRequest } from '@a2a-js/sdk';
import { UnsupportedOperationError } from '@a2a-js/sdk/errors';
import { DefaultRequestHandler, InMemoryTaskStore, type ServerCallContext } from '@a2a-js/sdk/server';
import { agentCardHandler, jsonRpcHandler, UserBuilder } from '@a2a-js/sdk/server/express';
import express, { type Express } from 'express';
import { createLogger } from 'logger';
import type { TaskExecutor } from './taskExecutor.js';

const logger = createLogger('agent-server');

export const AGENT_PORT = 9000;

/** Enough for the largest spool list the contracts allow. */
const MAX_BODY = '2mb';

interface CardOptions {
  name: string;
  description: string;
  skills: Pick<AgentSkill, 'id' | 'name' | 'description' | 'tags' | 'examples'>[];
}

/** What other agents read to find out what this one does and how to reach it. */
export function agentCard({ name, description, skills }: CardOptions, url: string): AgentCard {
  return {
    name,
    description,
    version: '1.0.0',
    supportedInterfaces: [{ url, protocolBinding: 'JSONRPC', protocolVersion: A2A_PROTOCOL_VERSION, tenant: '' }],
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false, extensions: [] },
    defaultInputModes: ['text/plain', 'application/json'],
    defaultOutputModes: ['text/plain', 'application/json'],
    skills: skills.map((skill) => ({ ...skill, inputModes: [], outputModes: [], securityRequirements: [] })),
    // IAM decides who may call, before a request gets here. The card has no way to say "AWS SigV4".
    securitySchemes: {},
    securityRequirements: [],
    signatures: [],
    provider: undefined,
  };
}

/** Where callers reach this agent. AgentCore sets the variable, without the last slash the card's address needs. */
export function publicUrl(port: number): string {
  const url = process.env.AGENTCORE_RUNTIME_URL;
  return url ? url.replace(/\/*$/, '/') : `http://localhost:${port}/`;
}

/** Refuses a message for a task that's still busy with the one before it, instead of mixing the two up. */
class OneTurnAtATime<Answer> extends DefaultRequestHandler {
  constructor(
    card: AgentCard,
    private readonly executor: TaskExecutor<Answer>,
  ) {
    super(card, new InMemoryTaskStore(), executor);
  }

  override async sendMessage(params: SendMessageRequest, context: ServerCallContext) {
    if (this.executor.isWorkingOn(params.message?.taskId ?? '')) {
      throw new UnsupportedOperationError('This task is still working on the previous message');
    }
    return super.sendMessage(params, context);
  }
}

export function createAgentApp<Answer>(card: AgentCard, executor: TaskExecutor<Answer>): Express {
  const requestHandler = new OneTurnAtATime(card, executor);
  const app = express();
  app.disable('x-powered-by');
  app.get('/ping', (_request, response) => void response.json({ status: 'Healthy' }));
  app.use(`/${AGENT_CARD_PATH}`, agentCardHandler({ agentCardProvider: requestHandler }));
  // Read here because the SDK's own limit is 100 KB, about 200 spools.
  app.use(express.json({ limit: MAX_BODY, type: ['application/json', 'application/a2a+json'] }));
  app.use('/', jsonRpcHandler({ requestHandler, userBuilder: UserBuilder.noAuthentication }));
  return app;
}

/** Listens on every interface unless told otherwise: AgentCore calls from outside the container. */
export function serve(app: Express, name: string, port = AGENT_PORT, host = '0.0.0.0'): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, (error?: Error) => {
      if (error) return reject(error);
      logger.info('Agent listening', { agent: name, port });
      resolve(server);
    });
  });
}
