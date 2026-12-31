import { AgentConnection, type AgentAddress } from '../common/client.js';
import { callBedrock } from '../common/model.js';
import { AGENT_PORT, agentCard, createAgentApp, publicUrl } from '../common/server.js';
import { TaskExecutor } from '../common/taskExecutor.js';
import { PRINTDESK_CARD, printdeskAgent } from './agent.js';

/** `filamentAddress` is asked once per conversation, with that conversation's ID. */
export const printdeskApp = (filamentAddress: (conversationId: string) => AgentAddress, port = AGENT_PORT) =>
  createAgentApp(
    agentCard(PRINTDESK_CARD, publicUrl(port)),
    new TaskExecutor(
      printdeskAgent(callBedrock, () => {
        const conversationId = crypto.randomUUID();
        return AgentConnection.open(filamentAddress(conversationId), conversationId);
      }),
    ),
  );
