# How the assistant works

A small AI model (Claude Haiku 5.5, on Amazon Bedrock) answers the questions. It never sees the database. It asks for what it needs through eight tools, and our code runs them, only for the workspace you're in.

```mermaid
sequenceDiagram
    participant B as Browser
    participant C as chat
    participant M as Model (Bedrock)
    B->>C: What black PLA do I have?
    C->>C: Signed in? May they read filament here?
    C->>M: The question, and the tools
    M-->>C: search_spools, black and PLA
    C-->>B: Looking at the spools
    C->>C: Look it up
    C-->>B: IDs of the spools, for the cards
    C->>M: What was found
    M-->>B: The answer, word by word
```

## The tools

| Tool | What it gives |
|---|---|
| `search_spools` | Spools by color, material, finish, brand, name, diameter, location, status, or low stock |
| `get_spool_details` | Everything about one spool |
| `get_workspace_summary` | Totals: spools, grams, brands, low ones, and how much of each material |
| `get_spool_history` | The prints made from one spool, and when its weight was set by hand |
| `list_printers` | Every printer, and the spool in each slot |
| `list_prints` | Prints by day, name or printer, with what they used together |
| `list_projects` | Every project: how much is printed, and whether its spools are enough |
| `get_project` | One project: its files, parts, and what each filament still needs |

They all only read. There is no tool that changes something, so the assistant can't either.

The tools do the adding up. A model is good at words and bad at sums, so it gets totals and not only lists.

## Who may see what

1. The function checks who is signed in, and that they have the Read permission in the workspace of the page. Without it, the model isn't even called.
2. Every tool looks in that workspace, and only there. **The workspace is never the model's choice.** If it names one, that's ignored, and a spool or project of another workspace is not found.
3. Names of people are left out of what the model gets. It can't say who did something.

## What it knows about your question

Besides the question, the page sends your time zone, for what "this week" means, and which spool or project you have open, for what "this spool" means.

## Why it has its own route

The other requests go through API Gateway, which waits for a whole answer. This one arrives word by word, so the browser calls the `chat` function directly, through CloudFront at `/chat`. That also means the function checks the sign-in and the permission itself.

The answer is a stream with one JSON object on each line:

| Line | What the page does |
|---|---|
| `{"type": "step", "lookingAt": "prints"}` | Says what it's looking at, until there are words |
| `{"type": "text", "delta": "You have"}` | Adds the words |
| `{"type": "spools", "ids": ["7f3a..."]}` | Shows cards, from the spools it already has |
| `{"type": "error", "message": "..."}` | Shows the message |
| `{"type": "done"}` | Ends. Without this line, the answer was cut off |

## Limits

| What | At most |
|---|---|
| **Messages sent with a question** | 20 |
| **One question** | 2,000 characters |
| **One answer** | 8,192 tokens, its thinking included |
| **Rounds of tools for one question** | 8 |
| **Prints, or rows of a history, in one list** | 50, with totals over all of them |
| **Time for one answer** | 60 seconds |

The model is paid for by the word, so these also cap what a question can cost.

## Good to know

- **What the model asks for is checked** like any other input. A mistake goes back to it as an error, so it can try again.
- **Conversations aren't stored or logged.** The browser keeps one in its tab. Logs say which tool was called and how many spools it found.
- **The model's name is in three places:** the code, the permission to use it in `template.yaml`, and the permissions boundary. Change all three.

## Where in the code

- The conversation: [`handleChat.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/chat/orchestrators/handleChat.ts), and the tools in [`tools.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/chat/util/tools.ts)
- What the model gets to see: [`answers.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/chat/util/answers.ts)
- The model and what it's told: [`assistant-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/assistant-service/index.ts)
- The page: [`features/chat/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/chat)
