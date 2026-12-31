# Print agents

Ask "can I print this 240 g bracket in black PETG?" and get back whether you can, with which spool, and what to do first.

Two agents answer, talking to each other over [A2A](https://a2a-protocol.org/) 1.0. `printdesk` talks to you. `filament` knows about spools, and `printdesk` asks it. Both use Claude Haiku 5.5 on Amazon Bedrock. How they work together is in the [wiki](../../wiki/Print-agents.md), and what comes next in the [plan](../docs/print-agents-plan.md).

## Try them on your computer

You need Node 24 and AWS credentials that may call `us.anthropic.claude-haiku-5-5` in `us-east-1`. Nothing has to be deployed. From `webapp/agents/`:

```bash
npm install
npm start                                                         # printdesk on port 9000, filament on 9001
npm run ask -- "Can I print this 240 g bracket in black PETG?"    # in a second terminal
```

Without `--spools` it uses a small made-up inventory. Questions that make the agents ask something back:

- "Can I print a PETG bracket?" (no weight)
- "Can I print 240 g in green PETG?" (there is none)
- "Can I print 900 g in white PLA?" (not enough left)

| Option | Meaning |
|---|---|
| `--spools <file>` | Your own spools: a file with what `GET /workspaces/{workspaceId}/spools` returned |
| `--url <address>` | An agent running somewhere else on your computer. `http://localhost:9001/` talks to `filament` directly, but this program only reads `printdesk`'s answers |
| `--arn <runtime ARN>` | The deployed agent |

## Call the deployed one

[Turn them on](../../codepipeline/README.md#turning-on-the-print-agents) first. Then:

```bash
ARN=$(aws cloudformation describe-stacks --stack-name filacrypt --region us-east-1 \
  --query "Stacks[0].Outputs[?OutputKey=='PrintdeskRuntimeArn'].OutputValue" --output text)
npm run ask -- --arn "$ARN" "Can I print this 240 g bracket in black PETG?"
```

Your AWS login needs `bedrock-agentcore:InvokeAgentRuntime` and `bedrock-agentcore:GetAgentCard` on that runtime and its `/runtime-endpoint/DEFAULT`.

## Look at the protocol

With `npm start` running, the card is what other agents read:

```bash
curl -s localhost:9001/.well-known/agent-card.json
```

A message by hand. The version header matters: without it the agent takes the call for A2A 0.3 and refuses it.

```bash
curl -s localhost:9001/ -H 'Content-Type: application/json' -H 'A2A-Version: 1.0' -d '{
  "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": { "message": { "messageId": "1", "role": "ROLE_USER", "parts": [
    { "text": "Which spool for a PETG bracket?" },
    { "data": { "spools": [{ "id": "a", "brand": "Prusament", "materialType": "PETG", "materialName": "PETG Jet Black",
                             "colorHex": "#101010", "remainingWeightG": 780, "status": "stored" }] } } ] } } }'
```

## What is where

| Path | What it is |
|---|---|
| `src/filament/agent.ts`, `src/printdesk/agent.ts` | Each agent's prompt, tools and card |
| `src/common/toolLoop.ts` | Model call, tool, result, repeat. A question is a tool call that waits for its result |
| `src/common/taskExecutor.ts` | Turns that into A2A tasks |
| `src/common/server.ts`, `client.ts` | Serving A2A, and calling it |
| `src/common/agentCore.ts` | Signed calls to an agent on AWS |
| `src/common/contracts.ts` | What the agents send each other |
| `src/client/` | The `ask` program and the made-up spools |

Tests run with the backend's: `npm test -- agents` from `webapp/`.

An image, from `webapp/`: `docker build -f agents/Dockerfile --build-arg AGENT=filament -t filament .`
