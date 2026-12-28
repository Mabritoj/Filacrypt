# Live updates and notifications plan

Status: both phases are built, not deployed yet · Jira: IRB-47 · Date: 2026-12-28 · Scope: `infrastructure/`, `handlers/`, `layers/common/`, `website/`. Goes with [printers-and-print-tracking-plan.md](printers-and-print-tracking-plan.md), which works without it.

## 1. Summary

Once printers report their own prints, things change in Filacrypt while nobody is touching it. Two things follow:

1. **Live updates.** A page that is open shows the change by itself, without a full page refresh.
2. **Notifications.** Filacrypt tells you about the few changes that need you, such as a print with no spool. They appear on the website only.

Both need the server to be able to speak first, so they share one WebSocket.

### Not in this version

- Email, phone push or any other notification outside the website. With the site closed, notifications wait in the list until you open it.
- Progress of a running print.
- Showing who else is looking at a page.
- Slack, Discord or webhooks.

## 2. How live updates work

The WebSocket is only a doorbell. It says that something changed, and the website fetches the change through the API it already uses.

1. You sign in, and the website opens one WebSocket to your own private channel.
2. A print is reported, and Filacrypt saves it.
3. Filacrypt sends a short message to the channel of each member of the workspace.
4. The website fetches what changed, if the page you're on shows it.
5. Only those parts of the page change. Scroll position, search, filters and open panels stay as they are.

```json
{ "type": "print.changed", "workspaceId": "...", "spoolIds": ["7f3a..."], "waitingChanged": false, "requestId": "..." }
```

Messages carry IDs, never names or weights. So the API's permission checks stay the only way to read data, and a lost message can't leave a wrong number on screen for good.

### Keeping it quiet

| You're on | A print used spools A and B |
|---|---|
| Printers | Fetches spools, and "needs a spool" if it changed |
| Inventory | Fetches the spool list once |
| Spool A | Fetches spool A and its history |
| Spool C | Nothing |
| Account settings | Nothing |

- **Not on screen:** only marked as out of date, and fetched when you open a page that shows it. TanStack Query's `invalidateQueries` already does this.
- **One message per print,** however many spools it used.
- **Messages close together are combined:** the website waits 2 seconds and then fetches once.
- **Hidden tabs wait** and catch up once when you come back.
- **Your own changes are skipped,** except for notifications, since no answer to a request says which ones it led to. The message has the ID of the request that caused it, which the API already returns as `X-Correlation-Id`. The API's CORS settings must expose that header before the website can read it.
- **After a dropped connection** the website reconnects and refreshes what is on screen once, since it may have missed something.

No prompt asks you to refresh. A message appears only when an update clashes with something you are doing, beside that thing, such as the weight slider.

## 3. The WebSocket

**AWS AppSync Events**, a managed service that holds the connections and passes messages on.

| | AppSync Events | API Gateway WebSockets |
|---|---|---|
| Who tracks connections | AWS | Us: a table, plus cleaning up dead ones |
| Sign-in | Takes the Cognito sign-in | We write the check |
| Known limits | Connection length not confirmed | 2 hours, or 10 minutes without traffic |
| In the website | One small file, `lib/liveChannel.ts` | The same |

- **One private channel per person:** `/users/{userId}`. A small handler on the channel refuses anyone whose Cognito ID isn't the one in the path. AWS documents this pattern.
- **The server picks who hears about a change,** from the workspace's current members. Someone removed from a workspace stops hearing about it with the next change, with nothing to disconnect.
- **Only the backend can send.** Browsers sign in with Cognito and can only listen. The backend sends with its IAM role.
- **Sending never breaks a save.** It happens after the data is saved, and a failure is only logged.

**Cost:** AWS lists $1.00 per million operations and $0.08 per million minutes connected. A tab open all day, every day, is about 43,000 minutes a month, or a third of a cent. At today's size this is close to free.

**What it adds to the stack:** a nested stack (`AWS::AppSync::Api`, `AWS::AppSync::ChannelNamespace`), permission for the workspace function to publish, and a `VITE_*` value for the website. A new nested stack also has to be listed in the pipeline's deploy role and two of the policies in `codepipeline/iam/`, and the boundary policies there are published by hand.

**The website speaks the protocol itself.** `aws-amplify` has a client for it, but it is marked experimental, doesn't try again when the first connection fails, and adds about 17 KB. Ours signs in with the Cognito access token, connects again when the line drops or goes quiet (after 1 second, then longer each time, up to a minute) and catches up once it is back. A local stand-in for AppSync accepted Amplify's client and ours alike.

**Sending is signed by hand.** AWS has no SDK client for publishing, so `live-channel` signs the request with the function's own credentials. A test compares it with AWS's signer.

**To check after the first deploy:** the sign-in and the channel handler against the real service, how long one connection may last (reconnecting covers any limit), and which form of ARN the deploy role needs for AppSync (see `codepipeline/iam/README.md`).

## 4. Notifications

A bell in the top bar shows how many are unread and opens a list. Each one says what happened and links to where you deal with it. It appears right away when the website is open, and is waiting there when it isn't.

| Notification | When | Who gets it | Goes to |
|---|---|---|---|
| A print needs a spool | A print is recorded and part of it has no spool | Members who can update filament | Printers page |
| Spool running low | A print takes a spool below the workspace's low stock threshold | Members who can view filament | The spool |
| Check this print | A row is flagged: spool changed mid-print, wrong material, printer restarted | Members who can update filament | The spool's history |

- **One notification per event, not per check.** A spool already below the threshold doesn't notify again until it has been refilled above it.
- **It clears itself.** Once all of a print has a spool, its notification is done for everyone. The same when its printer is left out.
- **Nothing for a normal finished print.** It needs nothing from you, and printer apps already send that one.
- **Kept for 90 days,** then removed by DynamoDB.
- **Settings:** each person can turn each kind on or off. All three start on.

| Item | PK | SK |
|---|---|---|
| Notification | `USER#{userId}` | `NOTIFICATION#{createdAt}-{hash}` |
| Settings | `USER#{userId}` | `NOTIFICATIONSETTINGS` |

The hash is made from the kind and the print or spool, so a notification has the same ID in everyone's list and is made only once. DynamoDB removes them through the table's time to live (`expiresAt`). Deleting an account deletes its notifications, and leaving a workspace deletes those from that workspace.

## 5. Phases

| Phase | What you get | Stories |
|---|---|---|
| **1. Live updates** | Open pages show changes by themselves | IRB-48 to IRB-50 |
| **2. Notifications** | The bell, the list and the settings | IRB-51 to IRB-54 |

Phase 1 can start any time. It becomes worthwhile once printers report prints (phase 2 of the printers plan). The first notifications need that phase.

## 6. Decisions

Settled in review on 2026-12-28:

1. **The first notifications** are the three above.
2. **There is no "print finished" notification,** not even as a setting.
3. **Notifications are on the website only.** No email or phone push.

## 7. Alternative to weigh later: DynamoDB Streams

Not decided and not planned. Today the workspace function saves a change and then sends the message itself. Instead, the table's stream could trigger a second function that only sends messages.

**How it would decide what to send:** by the `type` of the row that changed.

| Row that changed | Message |
|---|---|
| `SPOOL` | `spool.changed` with its ID |
| `PRINTER`, `SLOT` | `printer.changed` with the spools that went in or out |
| `USAGE_EVENT` | `print.changed` with the spool it belongs to |
| `NEEDSPOOL` | `print.changed`, waiting list changed |
| `NOTIFICATION` | `notification.changed`, to that person only |
| Any other | Nothing. The trigger's filter drops it before the function runs |

It would skip a row where only `updatedAt` differs, look up the workspace's members as today, and merge a batch into as few messages as possible.

| | The function sends it (now) | Streams |
|---|---|---|
| Separation | Every orchestrator that changes something calls `announce` | One function does nothing else, and the only one allowed to publish |
| New code that saves something | Has to remember to announce it | Covered already, unless it adds a new type of row |
| If sending fails | Logged, and the message is lost | Tried again, for up to 24 hours |
| Speed | Right after the save | Usually under a second, never guaranteed. Hidden by the 2 seconds the website waits |
| One print | One message | Several rows, maybe in several batches. The website combines them |
| Your own changes | Skipped, by request ID | Rows have no request ID: save one on each, or accept one extra fetch |
| To run | Nothing extra | A function, a stream, a retry limit and a place for failures. Without a limit, one bad batch holds up those behind it |

**Creating notifications would stay where it is.** "Running low" counts only when a print caused it, and the spool's row doesn't say what did. The stream would only announce them.

**Worth switching when** other functions start changing the same data, sending slows requests down, a message must not get lost, or the separation alone is worth another function. Deploy the current version first, so sign-in and channels are proven before the sender is swapped. The website should need little or no change.
