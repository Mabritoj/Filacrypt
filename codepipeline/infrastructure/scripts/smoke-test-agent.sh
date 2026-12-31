#!/usr/bin/env bash
# Starts an agent's image the way AgentCore does and checks that it answers.
# No AWS account needed: nothing here calls a model.
#   bash smoke-test-agent.sh <image> <agent name>
set -euo pipefail

IMAGE="$1"
AGENT="$2"

# Any runtime ARN will do: printdesk only needs one to start.
CONTAINER=$(docker run -d -P \
  -e FILAMENT_RUNTIME_ARN=arn:aws:bedrock-agentcore:us-east-1:000000000000:runtime/smoke_test "$IMAGE")
trap 'docker logs "$CONTAINER"; docker rm -f "$CONTAINER" >/dev/null' EXIT
ADDRESS=$(docker port "$CONTAINER" 9000/tcp | head -n 1)

for _ in $(seq 1 30); do
  curl -fs "http://$ADDRESS/ping" >/dev/null 2>&1 && break
  sleep 0.5
done

curl -fsS "http://$ADDRESS/ping" | grep -q '"Healthy"'
curl -fsS "http://$ADDRESS/.well-known/agent-card.json" | grep -q "\"name\":\"$AGENT\""
# A real A2A call. There are no spools in it, so the agent turns it down before it needs a model.
curl -fsS "http://$ADDRESS/" -H 'Content-Type: application/json' -H 'A2A-Version: 1.0' \
  -d '{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"message":{"messageId":"smoke","role":"ROLE_USER","parts":[{"text":"hello"}]}}}' |
  grep -q TASK_STATE_REJECTED
[ "$(docker exec "$CONTAINER" id -u)" != 0 ] || { echo "$AGENT runs as root"; exit 1; }
echo "$AGENT: OK"
