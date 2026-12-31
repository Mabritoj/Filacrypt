# Print agents plan

Status: phase 1 built, not deployed yet · Date: 2026-12-31 · Scope: `agents/`, `infrastructure/agents.yaml`, `codepipeline/`, and later `handlers/chat/`

How the agents work today is in the [wiki](../../wiki/Print-agents.md), and how to run them in [`agents/README.md`](../agents/README.md). This page is about why they are built this way, and what comes next.

## 1. Summary

You ask "can I print this 240 g bracket in black PETG?" and get a print plan. Separate agents work it out and talk to each other over A2A 1.0:

| Agent | Job | Speaks A2A as |
|---|---|---|
| `printdesk` | Takes the request, asks the others, asks you when needed, writes the plan | Server and client |
| `filament` | Picks a spool and explains why | Server |
| `printer` (phase 3) | Picks a printer and slot from what is loaded where | Server |

### Goals

- Learn A2A 1.0 by using its main parts: agent cards, messages, tasks, questions, artifacts, streaming.
- End with something useful: a check before printing, inside Filacrypt's chat.

### Not in this version

- Starting, stopping or watching prints. Filacrypt knows what is loaded, not whether a printer is busy.
- Slicing files or estimating grams. You give the weight.
- Changing anything in Filacrypt. The agents only read what they are sent.

### Is A2A the right tool?

With one owner and two small agents, a few tools in the chat could do most of this. A2A earns its place when agents are built and changed separately, keep their reasoning to themselves, and hold a conversation instead of answering one call. It's built that way on purpose, to learn it. The parts that would be the same either way (weights, spool lookup) are plain code.

## 2. Decisions

| Decision | Choice | Why |
|---|---|---|
| Where it lives | In Filacrypt, as its own nested stack (`AgentsStack`) | The agents are about Filacrypt's spools |
| Language | TypeScript | Like the rest of Filacrypt. They share its logger and color names |
| Packaging | Container images, arm64 | Chosen over uploading a code zip. The same image can be tried on any machine |
| Images | One per agent from one Dockerfile, in one repository made by the pipeline stack | Each agent is a program of its own, with nothing shared at run time |
| Model | Claude Haiku 5.5 for every agent | Next step up, if `printdesk` needs it: Claude Sonnet 5.6 |
| A2A version | 1.0 only | 0.3 calls are refused. AWS's own guide still shows 0.3, so don't copy its examples |
| A2A library | `@a2a-js/sdk` with Express | AWS's TypeScript wrapper does the same, but adds a second web server and several AWS clients for what is about 30 lines |
| Agent to agent | One request, one answer. No streaming | The whole task comes back at once. Streaming is for people (phase 2) |
| Agent loop | Our own | It has to stop at a question and go on in a later request |
| Gateway | None | Agents call each other directly on AgentCore Runtime. See phase 4 |
| Spools | The caller sends them with the request | The agents need no key to Filacrypt, and only see what that person may see |
| Off by default | `DeployAgents` in the pipeline | They need IAM policies that are published by hand |

### Things AgentCore does that A2A doesn't expect

- **It drops the `A2A-Version` header** unless the runtime lists it. The agent then takes the call for 0.3 and refuses it with `-32009`. `infrastructure.test.ts` checks that both runtimes list it.
- **It answers 409** while a session is starting or stopping. `agentCore.ts` tries again a few times.
- **A session is one machine**, chosen by a header. The caller uses one UUID for the session and the A2A `contextId`, so a follow-up finds its task in memory.
- **The card's address isn't trusted.** The caller keeps the address it was given, so a changed card can't send signed requests and spools somewhere else.

## 3. Phases

### Phase 1: two agents that talk (built)

| # | Story | State |
|---|---|---|
| 1.1 | Shared code: server, signed client, agent loop, contracts | Done |
| 1.2 | `filament` and `printdesk` | Done. Tested with a scripted model |
| 1.3 | Command-line client | Done |
| 1.4 | Nested stack, image build, IAM policies | Done. Linted, never deployed |
| 1.5 | Prove it with the real model, on a computer | **To do:** the three questions in `agents/README.md` |
| 1.6 | Prove A2A 1.0 on AWS | **To do:** a question and its answer through `--arn` |

### Phase 2: make it dependable

| # | Story | Done when |
|---|---|---|
| 2.1 | Tasks and conversations in DynamoDB, kept for a day | A question can be answered after the session has ended |
| 2.2 | Streaming to the client: "asking filament...", then the plan | The command line shows progress |
| 2.3 | One log line per A2A call and per model call, with time and tokens. Log retention, dashboard, alarms | You can see calls, failures and cost per agent |
| 2.4 | About 20 requests with expected outcomes | One command runs them on the real model and reports a score |

2.4 decides whether Haiku is good enough for `printdesk`.

### Phase 3: in Filacrypt

| # | Story | Done when |
|---|---|---|
| 3.1 | A `check_print` tool in the chat that calls `printdesk` | It answers in the app, with real spools |
| 3.2 | Follow-up questions in the chat | Answering continues the same task |
| 3.3 | Tasks belong to a person | One person can't read or continue another's task |
| 3.4 | `printer` agent | The plan names a printer and slot, and says when a spool has to move |

The chat already checks that a person may read the workspace's filament, and reads the spools itself for its other tools. `check_print` does the same and puts the result in the message next to the question. It keeps nothing between requests, so 3.2 has to carry the open task's ID with the conversation. It also stops after 60 seconds, so measure a whole check first.

### Phase 4 (optional): A2A through a gateway

Nothing needs this. It's worth doing to learn it, or to let people without AWS credentials call `printdesk` from outside Filacrypt. A gateway of the MCP type can't have an agent as its target, so it would be a second gateway. Try it by hand first: whether the version header, the card and streaming get through it isn't known.

## 4. Risks

| Risk | How likely | Answer |
|---|---|---|
| A2A 1.0 fails somewhere on AgentCore | Low. One outside user reports that listing the header works; AWS's docs don't mention it | 1.6, before anything else is built on top |
| The account may not use Haiku 5.5 | Low. Haiku 4.5 works there, but access is per model | Check first ([how](../../codepipeline/README.md#turning-on-the-print-agents)). 4.5 needs other thinking settings, so going back is a code change |
| The model asks too much, or too little | Likely at first | 2.4, and the checks in code |
| A2A libraries change quickly | High | `package-lock.json` pins them. Upgrade on purpose |
| Too slow for the chat | Unknown | Measure in 1.6 |

## 5. What was checked, and how

| Claim | Basis |
|---|---|
| Two agents, a question passed on, and the same task carried on | Tests over real HTTP with a scripted model, and the built programs against a stand-in for Bedrock |
| A call without the version header is refused | Test |
| Requests are signed the way AWS expects | Same signature as AWS's own Python library for the same request |
| The images start, answer and don't run as root | Ran both as amd64. The arm64 ones were built but not run |
| AgentCore drops the header unless it's listed | [An outside contributor's report](https://github.com/aws/bedrock-agentcore-starter-toolkit/issues/591), tested by them on a deployed runtime |
| 409 while a session starts, port 9000, `/ping` | [AWS docs](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/runtime-a2a-protocol-contract.html) |
| The real model's answers | **Not tried yet** |
| Anything on AWS | **Not tried yet** |
