# Live updates

An open page changes by itself when someone else, another device or a plugin changes something. The server only sends a short "this changed" message. The page then fetches the change through the normal API.

Think of it as a doorbell: it tells you to look, not what is there.

```mermaid
sequenceDiagram
    participant P as iPad
    participant A as API (Lambda)
    participant S as AppSync
    participant C as Your computer
    C->>S: Opens a WebSocket at sign-in
    P->>A: Set Galaxy Black to 400 g
    A->>A: Save
    A->>S: Spool 7f3a changed
    A-->>P: Done
    S-->>C: Spool 7f3a changed
    C->>A: Get the spool list
    A-->>C: Galaxy Black, 400 g
```

## The five messages

| Message | Sent when | Goes to |
|---|---|---|
| `spool.changed` | A spool is added, edited or deleted | Everyone in the workspace |
| `printer.changed` | A printer is added, edited or removed. A spool is loaded, moved or unloaded, or deleted while loaded | Everyone in the workspace |
| `print.changed` | A print is recorded, gets its spool or is moved to another one. A plugin's printer is left out | Everyone in the workspace |
| `project.changed` | A [project](How-projects-work.md) is added, renamed or deleted, or its files or spools change | Everyone in the workspace |
| `notification.changed` | You get a [notification](Notification-rules.md), or one is dealt with | Only the people it's for |

A message has IDs in it, never names or weights:

```json
{
  "type": "print.changed",
  "workspaceId": "b1c2...",
  "spoolIds": ["7f3a..."],
  "waitingChanged": false,
  "requestId": "d4e5..."
}
```

`waitingChanged` says whether the list of prints that need a spool changed too. `requestId` is the request that caused it.

## What each page does

A page only fetches what it shows. Anything else is marked as out of date, and fetched when you open a page that needs it.

| Page you have open | `spool.changed` | `printer.changed` | `print.changed` |
|---|---|---|---|
| **Inventory** | The spool list | Printers, and the list if a spool moved | The spool list |
| **That spool's page** | The spool and its history | The spool and where it's loaded | The spool and its history |
| **Another spool's page** | Nothing | Printers | Nothing |
| **Printers** | Spools | Printers, and spools if one moved | Spools, and "needs a spool" if it changed |
| **Projects** | Spools | Nothing | Spools |
| **Account settings** | Nothing | Printers, on the Connections tab only | Nothing |

`project.changed` is only for the Projects pages: the list, and that project's page.

## How it stays quiet

- **Messages are combined.** The page waits 2 seconds and then fetches once, however many arrived.
- **Your own changes are skipped.** That page is up to date already. Your other tabs still use the message.
- **Hidden tabs wait.** They catch up once, when you come back.

## When something goes wrong

| What happens | What you notice |
|---|---|
| The connection drops | It reconnects by itself: after about a second, then less often, up to once a minute. Then it refreshes what's on screen, in case it missed something |
| A message can't be sent | The change is saved and the failure is logged. You see it when you come back to the tab |
| Live updates don't work at all | Everything else does. Pages refresh when you come back to the tab |

## What doesn't send a message

Members and their permissions, workspace settings, adding or removing a connection, and a plugin reporting a new printer. These change rarely, and you see them the next time they are read.

## Who can listen

Each person has one private channel, `/users/{their ID}`. AppSync refuses anyone else who tries to listen to it. Browsers can only listen: just the `workspace` and `projects` functions are allowed to send.

It looks up the workspace's members for every message, so someone who was removed hears nothing more.

## Where in the code

- The messages: [`live-update-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/live-update-service/index.ts), sent by `announce.ts` in [`workspace`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/workspace/util/announce.ts) and [`projects`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/projects/util/announce.ts)
- The WebSocket service: [`live-updates.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/infrastructure/live-updates.yaml)
- The browser's connection: [`liveChannel.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/lib/liveChannel.ts)
- What each message refreshes: [`useLiveUpdates.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/hooks/useLiveUpdates.ts)
