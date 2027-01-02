# Backend

The backend is eight Lambda functions in TypeScript. They share one layer with all the rules, and each request goes through the same four steps. Each step may only call the one below it, and a test fails if it doesn't.

```mermaid
flowchart LR
    W["Web layer<br/>index.ts"] --> O["Orchestrator<br/>one per route"]
    O --> D["Domain services<br/>the rules"]
    D --> T["Data tier<br/>talks to AWS"]
```

| Step | What it does | What it must not do |
|---|---|---|
| **Web layer** | Finds the route, checks the input, turns errors into answers | Know any rules |
| **Orchestrator** | The steps of one route, in order: read, change, tell others, answer | Talk to AWS |
| **Domain service** | The rules for one kind of thing, and its rows in the database | Know about HTTP, or about other services |
| **Data tier** | The only code that uses the AWS SDK | Know what the data means |

## Example: you change a weight

`PATCH /workspaces/{workspaceId}/spools/{spoolId}` with `{"remainingWeightG": 420}`

1. **`handlers/workspace/index.ts`** finds the route and checks the body: a number from 0 to 25,000.
2. **`handleUpdateSpool.ts`** asks `spool-service` to save it, then `usage-service` to add a line to the history.
3. **`spool-service`** saves it, if the weight still is what you saw.
4. **`data-layer`** sends it to DynamoDB.
5. Back in the orchestrator, `announce` tells other open pages, and the answer goes out.

## The functions

| Function | What it does | Memory |
|---|---|---|
| `filacrypt-workspace` | Spools, printers, prints, members and connections | 256 MB |
| `filacrypt-projects` | [Projects](How-projects-work.md) and their files | 256 MB |
| `filacrypt-identity` | Profile, account and notifications | 256 MB |
| `filacrypt-chat` | The [assistant](How-the-assistant-works.md) | 512 MB |
| `filacrypt-permission-authorizer` | Decides if a request to a workspace is allowed | 256 MB |
| `filacrypt-model-cleanup` | Deletes the 3D models of a deleted workspace | 128 MB |
| `filacrypt-cognito-triggers` | Writes the email with the sign-in code | 128 MB |
| `filacrypt-health` | Answers "I'm up" | 128 MB |

**Why not one for each route?** They'd all need the same table and the same code, and each would have its own slow first start. They're split where the permissions or the way of working differ: only `projects` may touch the model storage, only `chat` may use the AI model, and only `identity` may delete a sign-in.

## The domain services

They are in the shared layer, and every function imports them by name.

| Service | Looks after |
|---|---|
| `workspace-service` | A workspace and its settings |
| `member-service` | Members, roles and permissions, and the access rules |
| `user-service` | Profiles, preferences and signing up |
| `account-service` | Deleting an account, with everything in it. Uses other services |
| `spool-service` | Spools, searching them, and their colors |
| `usage-service` | The usage history of a spool |
| `printer-service` | Printers, slots, and what was in them when |
| `print-service` | [What a print took off which spool](How-a-print-is-charged.md) |
| `connection-service` | Connections, their keys, and matching their printers |
| `project-service` | Projects, files and the spools chosen |
| `model-service` | Storing 3MF files and making links to them |
| `notification-service` | [Who is told what](Notification-rules.md) |
| `live-update-service` | [Messages to open pages](Live-updates.md) |
| `assistant-service` | Which AI model, and what it's told |
| `tool-service` | [The tools the AI model can use](How-the-assistant-works.md). Uses other services |

Each kind of row belongs to one service. Only that service writes it. The one exception is a print: `print-service` also changes the spool's weight and history, so that it's all one transaction.

## Input and errors

- **Every route says what it takes** in `util/inputs.ts`, with limits. Anything else is a `400` that lists every wrong field. An unknown field is wrong too.
- **A rule that says no** throws `httpError(409, 'SLOT_CHANGED', '...')`. The web layer turns it into the answer.
- **Anything unexpected** becomes a `500` without details. The details are in the [logs](Logs.md).

## Adding a route

1. Add it to `template.yaml`, and to `ROUTE_REQUIREMENTS` in the authorizer.
2. Say what it takes in the handler's `util/inputs.ts`.
3. Write its orchestrator, and add it to the handler's `index.ts`.
4. Put the rules in the service they belong to.
5. Add it to [`openapi.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/openapi.yaml), [`api.md`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/api.md) and the list in [API](API.md).

The tests tell you which of these you forgot.

## Where in the code

- The functions: [`handlers/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/handlers)
- The layer: [`layers/common/src/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/layers/common/src), in `domain/`, `data/` and `shared/`
- Each service in detail: [`backend-service-layers.md`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/docs/backend-service-layers.md)
- The test that guards the steps: [`architecture.test.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/__tests__/architecture.test.ts)
