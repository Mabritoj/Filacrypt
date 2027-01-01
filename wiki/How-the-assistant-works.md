# How the assistant works

A small AI model (Claude Haiku 4.5, on Amazon Bedrock) answers the questions. It never sees the database. It asks for what it needs through three tools, and our code runs them, only for the workspace you're in.

```mermaid
sequenceDiagram
    participant B as Browser
    participant C as chat
    participant M as Model (Bedrock)
    B->>C: What black PLA do I have?
    C->>C: Signed in? May they read filament here?
    C->>M: The question, and the tools
    M-->>C: search_spools, black and PLA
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
| `get_workspace_summary` | Totals: spools, grams, brands, low ones, and how many of each material |

All three only read. There is no tool that changes something, so the assistant can't either.

## Why it has its own route

The other requests go through API Gateway, which waits for a whole answer. This one arrives word by word, so the browser calls the `chat` function directly, through CloudFront at `/chat`. That also means the function checks the sign-in and the permission itself.

The answer is a stream with one JSON object on each line:

| Line | What the page does |
|---|---|
| `{"type": "text", "delta": "You have"}` | Adds the words |
| `{"type": "spools", "ids": ["7f3a..."]}` | Shows cards, from the spools it already has |
| `{"type": "error", "message": "..."}` | Shows the message |
| `{"type": "done"}` | Ends. Without this line, the answer was cut off |

## Limits

| What | At most |
|---|---|
| **Messages sent with a question** | 20 |
| **One question** | 2,000 characters |
| **One answer** | 4,096 tokens, about 3,000 words |
| **Rounds of tools for one question** | 5 |
| **Time for one answer** | 60 seconds |

The model is paid for by the word, so these also cap what a question can cost.

## Good to know

- **The workspace is never the model's choice.** If it names one, that's ignored.
- **What the model asks for is checked** like any other input. A mistake goes back to it as an error, so it can try again.
- **Conversations aren't stored or logged.** Logs say which tool was called and how many spools it found.
- **The model's name is in two places:** the code, and the permission to use it in `template.yaml`. Change both.

## Where in the code

- The conversation: [`handleChat.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/chat/orchestrators/handleChat.ts), and the tools in [`tools.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/chat/util/tools.ts)
- The model and what it's told: [`assistant-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/assistant-service/index.ts)
- The page: [`features/chat/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/chat)
