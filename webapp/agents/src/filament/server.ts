import { callBedrock } from '../common/model.js';
import { AGENT_PORT, agentCard, createAgentApp, publicUrl } from '../common/server.js';
import { TaskExecutor } from '../common/taskExecutor.js';
import { FILAMENT_CARD, filamentAgent } from './agent.js';

export const filamentApp = (port = AGENT_PORT) =>
  createAgentApp(agentCard(FILAMENT_CARD, publicUrl(port)), new TaskExecutor(filamentAgent(callBedrock)));
