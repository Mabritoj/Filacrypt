/** The printdesk container. infrastructure/agents.yaml tells it which runtime the filament agent is. */
import { runtimeAddress } from '../common/agentCore.js';
import { serve } from '../common/server.js';
import { printdeskApp } from './server.js';

const filamentArn = process.env.FILAMENT_RUNTIME_ARN;
if (!filamentArn) throw new Error('FILAMENT_RUNTIME_ARN is not set');

void serve(
  printdeskApp((conversationId) => runtimeAddress(filamentArn, conversationId)),
  'printdesk',
);
