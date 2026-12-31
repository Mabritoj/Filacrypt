/**
 * Talks to the printdesk agent from a terminal:
 *
 *   npm run ask -- "Can I print this 240 g bracket in black PETG?"
 *
 * --arn <runtime ARN>   the deployed agent, signed with your AWS login
 * --url <address>       an agent running here (default http://localhost:9000/)
 * --spools <file>       your own spools, `{ "spools": [...] }` as Filacrypt's API returns them (default: made-up ones)
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { runtimeAddress } from '../common/agentCore.js';
import { AgentConnection } from '../common/client.js';
import { PRINT_PLAN, printPlanSchema, spoolListSchema } from '../common/contracts.js';
import { dataPart, readArtifact, textPart } from '../common/messages.js';
import { AGENT_PORT } from '../common/server.js';
import { sampleSpools } from './sampleSpools.js';

async function readSpools(file: string | undefined) {
  return spoolListSchema.parse(file ? JSON.parse(await readFile(file, 'utf8')) : { spools: sampleSpools });
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { arn: { type: 'string' }, url: { type: 'string', default: `http://localhost:${AGENT_PORT}/` }, spools: { type: 'string' } },
  });
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const request = positionals.join(' ') || (await terminal.question('What do you want to print? '));
    const inventory = await readSpools(values.spools);
    const conversationId = randomUUID();
    const printdesk = await AgentConnection.open(values.arn ? runtimeAddress(values.arn, conversationId) : { url: values.url }, conversationId);

    let reply = await printdesk.send([textPart(request), dataPart(inventory)]);
    while (reply.kind === 'question') {
      reply = await printdesk.send([textPart(await terminal.question(`${reply.text}\n> `))]);
    }
    if (reply.kind === 'failed') throw new Error(reply.text);

    const plan = readArtifact(reply.artifacts, PRINT_PLAN, printPlanSchema);
    if (!plan) throw new Error('The agent finished without a plan this program can read');
    console.log(`\n${plan.verdict.replaceAll('_', ' ').toUpperCase()}: ${plan.summary}`);
    plan.warnings.forEach((warning) => console.log(`- ${warning}`));
    if (plan.choice?.spool) {
      const { brand, materialName, remainingWeightG } = plan.choice.spool;
      console.log(`Spool: ${brand} ${materialName}, ${remainingWeightG} g left, ${plan.choice.requiredG} g needed with the margin`);
    }
  } finally {
    terminal.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
