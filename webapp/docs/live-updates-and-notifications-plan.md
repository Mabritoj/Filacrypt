# Live updates and notifications plan

Status: draft for review · Date: 2026-12-28 · Scope: `infrastructure/`, `handlers/`, `layers/common/`, `website/`. Nothing here is built yet. Goes with [printers-and-print-tracking-plan.md](printers-and-print-tracking-plan.md), which works without it.

## 1. Summary

Once printers report their own prints, things change in Filacrypt while nobody is touching it. Two things follow:

1. **Live updates.** A page that is open shows the change by itself, without a full page refresh.
2. **Notifications.** Filacrypt tells you about the few changes that need you, such as a print with no spool, in the app and later by email or push.

Both need the server to be able to speak first, so they share one WebSocket.

### Not in this version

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
{ "type": "print.recorded", "workspaceId": "...", "spoolIds": ["7f3a..."], "needsSpool": false, "requestId": "..." }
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
- **Your own changes are skipped.** The message has the ID of the request that caused it, which the API already returns as `X-Correlation-Id`. The API's CORS settings must expose that header before the website can read it.
- **After a dropped connection** the website reconnects and refreshes what is on screen once, since it may have missed something.

No prompt asks you to refresh. A message appears only when an update clashes with something you are doing, beside that thing, such as the weight slider.

## 3. The WebSocket

**Recommended: AWS AppSync Events**, a managed service that holds the connections and passes messages on.

| | AppSync Events | API Gateway WebSockets |
|---|---|---|
| Who tracks connections | AWS | Us: a table, plus cleaning up dead ones |
| Sign-in | Takes the Cognito sign-in | We write the check |
| Known limits | Connection length not confirmed | 2 hours, or 10 minutes without traffic |
| In the website | A client in the `aws-amplify` version already used | We write reconnecting ourselves |

- **One private channel per person:** `/users/{userId}`. A small handler on the channel refuses anyone whose Cognito ID isn't the one in the path. AWS documents this pattern.
- **The server picks who hears about a change,** from the workspace's current members. Someone removed from a workspace stops hearing about it with the next change, with nothing to disconnect.
- **Only the backend can send.** Browsers sign in with Cognito and can only listen. The backend sends with its IAM role.
- **Sending never breaks a save.** It happens after the data is saved, and a failure is only logged.

**Cost:** AWS lists $1.00 per million operations and $0.08 per million minutes connected. A tab open all day, every day, is about 43,000 minutes a month, or a third of a cent. At today's size this is close to free.

**What it adds to the stack:** a nested stack (`AWS::AppSync::Api`, `AWS::AppSync::ChannelNamespace`), permission for the workspace function to publish, and a `VITE_*` value for the website. A new nested stack also has to be listed in the pipeline's deploy role and two of the policies in `codepipeline/iam/`, and the boundary policies there are published by hand.

**To check first:** the Amplify events client is marked experimental in its source, so its API may change. How long one connection may last wasn't confirmed either, but reconnecting covers any limit.

## 4. Notifications

A bell in the top bar shows how many are unread and opens a list. Each one says what happened and links to where you deal with it. It appears right away when the app is open, and is waiting when it isn't.

| Notification | When | Who gets it | Goes to |
|---|---|---|---|
| A print needs a spool | A print is recorded and part of it has no spool | Members who can update filament | Printers page |
| Spool running low | A print takes a spool below the workspace's low stock threshold | Members who can view filament | The spool |
| Check this print | A row is flagged: spool changed mid-print, wrong material, printer restarted | Members who can update filament | The spool's history |

- **One notification per event, not per check.** A spool already below the threshold doesn't notify again until it has been refilled above it.
- **It clears itself.** Choosing a spool for a print marks that notification as done for everyone.
- **Nothing for a normal finished print** by default, since it needs nothing from you. It can be turned on.
- **Kept for 90 days,** then removed by DynamoDB.
- **Settings:** per person, for each kind: in the app, by email, or off.

| Item | PK | SK |
|---|---|---|
| Notification | `USER#{userId}` | `NOTIFICATION#{createdAt}#{id}` |

Removing them after 90 days needs a time-to-live setting on the table, which it doesn't have today. Deleting an account deletes its notifications, and leaving a workspace deletes those from that workspace.

### Outside the app

A WebSocket reaches only an open tab. For a phone in your pocket:

- **Email first.** The sending domain is already set up in SES, though only Cognito sends from it today. Prints that need a spool within the same hour share one email.
- **Push later.** Browsers can show push notifications with the site closed. On an iPhone or iPad that works only when the site has been added to the Home Screen, so it needs a trial first.

## 5. Phases

| Phase | What you get |
|---|---|
| **1. Live updates** | Open pages show changes by themselves |
| **2. Notifications in the app** | The bell, the list and the settings |
| **3. Outside the app** | Email, and a decision on push |

Phase 1 can start any time. It becomes worthwhile once printers report prints (phase 2 of the printers plan). The first notifications need that phase.

## 6. Questions for review

1. **Are those three the right first notifications?** Is there another you'd want from day one?
2. **Email:** on by default for "a print needs a spool", or off until someone turns it on?
3. **Finished prints:** off by default, as proposed?
