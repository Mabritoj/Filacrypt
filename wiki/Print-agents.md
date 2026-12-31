# Print agents

Two AI agents work out together whether you can print something. `printdesk` talks to you, and it asks `filament` which spool to use. They talk over A2A, an open protocol for agents.

Think of a shop: the person at the desk takes your order, and goes to the back to ask whoever looks after the shelves.

They are optional and off by default, and they are not part of the website yet. You talk to them with a small command-line program.

```mermaid
sequenceDiagram
    actor Y as You
    participant P as printdesk
    participant F as filament
    Y->>P: 240 g in green PETG? + my spools
    P->>F: 240 g, PETG, green + the spools
    F-->>P: No green. Black or orange?
    P-->>Y: No green. Black or orange?
    Y->>P: Black
    P->>F: Black
    F-->>P: Jet Black, 780 g left
    P-->>Y: Yes, with Jet Black. Load it first
```

## Who does what

| | `printdesk` | `filament` |
|---|---|---|
| **Its job** | Says whether the print can start | Picks a spool |
| **Can ask** | You, and `filament` | Whoever called it |
| **Answers with** | A print plan: ready, ready with warnings, or blocked | A spool, or why there is none |
| **Model** | Claude Haiku 5.5 | Claude Haiku 5.5 |

## How one agent knows about the other

- **Where it is:** `printdesk` is given `filament`'s address when it's deployed.
- **What it can do:** every agent publishes a card, a short description of its skills. `printdesk` reads it, and that text is what tells its model when to ask.
- **Who may call:** AWS checks every call. Of the two, only `printdesk` may call the other.

## Questions

Each request is a **task**. When an agent needs to know something, its task waits with the state "input required". Your answer goes to the same task, and the agent carries on where it stopped.

There are two tasks in the example above: yours with `printdesk`, and `printdesk`'s own with `filament`. An unanswered question is kept for 15 minutes.

## What the model doesn't decide

The models read the request, choose what to look up and write the sentences. Code does the rest:

- **Weights.** A print needs its own weight plus 5%, or plus 10 g if that is more. A 240 g print needs a spool with 252 g left.
- **The spool.** It has to be one of yours, in use or stored, with enough left. The answer is copied from its record.
- **The verdict.** Without a spool from `filament` a plan is always blocked.

## What they can see

Only the spools sent with the request. The agents can't read Filacrypt's database, and fields they don't need, such as the price, are dropped on arrival.

## When something goes wrong

| What happens | What you get |
|---|---|
| `filament` fails or refuses | A blocked plan that says so |
| `printdesk` fails, or can't reach `filament` | A failed task. Ask again |
| A model goes in circles | The task fails after 12 model calls |

## Where in the code

- The two agents: [`filament`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/agents/src/filament/agent.ts) and [`printdesk`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/agents/src/printdesk/agent.ts)
- What they share: [`webapp/agents/src/common/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/agents/src/common)
- How they are deployed: [`agents.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/infrastructure/agents.yaml)
- How to run them: [`webapp/agents/README.md`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/agents/README.md)
