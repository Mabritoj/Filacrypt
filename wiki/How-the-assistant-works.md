# How the assistant works

A small AI model (Claude Haiku 5.5, on Amazon Bedrock) answers the questions. It never sees the database. It asks for what it needs through nine tools, and our code runs them, only in workspaces you may see.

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
    C->>C: May they look in that workspace? Look it up
    C->>M: What was found
    M-->>B: The answer, word by word
    M-->>C: show_cards, these two
    C-->>B: Their IDs, for the cards
```

## The tools

| Tool | What it gives |
|---|---|
| `list_workspaces` | The workspaces you're in, and which one is open |
| `search_spools` | Spools by color, material, finish, brand, name, diameter, location, status, or low stock |
| `get_spool_details` | Everything about one spool |
| `get_workspace_summary` | Totals: spools, grams, brands, low ones, and how much of each material |
| `get_spool_history` | The prints made from one spool, and when its weight was set by hand |
| `list_printers` | Every printer, and the spool in each slot |
| `list_prints` | Prints by day, name or printer, with what they used together |
| `list_projects` | Every project: how much is printed, and whether its spools are enough |
| `get_project` | One project: its files, parts, and what each filament still needs |

Each of the others looks in one workspace: the open one, unless the model names another.

They all only read. There is no tool that changes something, so the assistant can't either.

The chat has one tool of its own, `show_cards`. See [What gets a card](#what-gets-a-card).

The tools do the adding up. A model is good at words and bad at sums, so it gets totals and not only lists.

## Who may see what

1. The function checks who is signed in, and that they have the Read permission in the workspace of the page. Without it, the model isn't even called.
2. The model can ask to look in another workspace, but **our code decides if it may.** Every time a tool runs, it first checks that you're in that workspace with the Read permission. If not, nothing in it is read, and the model hears that you can't look there.
3. A tool then looks in that one workspace only. A spool or project of another one is not found.
4. Names of people are left out of what the model gets. It can't say who did something.

## What gets a card

Spools and projects can have one. An answer is only words, unless the model calls `show_cards`. It gives the IDs of the spools or projects its answer is about, or asks for all that were found. "How much PLA do I have?" needs no cards. "Which PLA is the oldest?" needs one.

Our code only passes on what a tool found for this question, in the workspace that is open. So a made-up one never shows. If the answer is already there, it ends with the cards, without asking the model again.

The page shows the first five. A button shows the rest.

## What it knows about your question

Besides the question, the page sends your time zone, for what "this week" means, and which spool or project you have open, for what "this spool" means.

## Why it has its own route

The other requests go through API Gateway, which waits for a whole answer. This one arrives word by word, so the browser calls the `chat` function directly, through CloudFront at `/chat`. That also means the function checks the sign-in and the permission itself.

The answer is a stream with one JSON object on each line:

| Line | What the page does |
|---|---|
| `{"type": "step", "lookingAt": "prints"}` | Says what it's looking at, until there are words |
| `{"type": "text", "delta": "You have"}` | Adds the words |
| `{"type": "spools", "ids": ["7f3a..."]}` | Shows cards under the answer, from the spools it already has |
| `{"type": "projects", "ids": ["b21c..."]}` | The same for projects, which it gets when it doesn't have them yet |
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

- **For example,** "How much PLA do we have at home and at the club?" makes it call `list_workspaces`, and then `get_workspace_summary` once for each.
- **The tools don't know about the chat.** They're in a service of their own, so another app could use them with the same checks.
- **What the model asks for is checked** like any other input. A mistake goes back to it as an error, so it can try again.
- **Conversations aren't stored or logged.** The browser keeps one in its tab. Logs say which tool was called and how many spools it found.
- **The model's name is in three places:** the code, the permission to use it in `template.yaml`, and the permissions boundary. Change all three.

## Where in the code

- The conversation: [`handleChat.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/chat/orchestrators/handleChat.ts)
- The tools: [`tool-service`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/layers/common/src/domain/tool-service), with what the model gets to see in [`answers.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/tool-service/answers.ts)
- The cards: [`showCards.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/chat/util/showCards.ts)
- The model and what it's told: [`assistant-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/assistant-service/index.ts)
- The page: [`features/chat/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/chat)
