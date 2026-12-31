/** Both agents on this computer, talking to each other over plain HTTP. The models still run on Bedrock. */
import { AGENT_PORT, serve } from './common/server.js';
import { filamentApp } from './filament/server.js';
import { printdeskApp } from './printdesk/server.js';

const FILAMENT_PORT = AGENT_PORT + 1;
/** Nothing asks who is calling here, so only this computer may. */
const HOST = '127.0.0.1';

async function main() {
  await serve(filamentApp(FILAMENT_PORT), 'filament', FILAMENT_PORT, HOST);
  await serve(printdeskApp(() => ({ url: `http://${HOST}:${FILAMENT_PORT}/` })), 'printdesk', AGENT_PORT, HOST);
}

void main();
