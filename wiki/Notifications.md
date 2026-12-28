# Notifications

The bell at the top tells you about the few things that need you. There are three kinds, all on until you turn them off. They appear on the website only: no email, no phone messages.

```mermaid
flowchart TD
    P["A print is recorded"] --> A{"Do we know<br/>every spool it used?"}
    A -->|No| N["Needs a spool"]
    P --> B{"Did it take a spool<br/>below the limit?"}
    B -->|Yes| L["Running low"]
    P --> C{"Did something<br/>look wrong?"}
    C -->|Yes| K["Check this print"]
```

A normal print sends nothing. One print can send more than one kind.

## The three kinds

| Kind | In the code | Sent when | Who gets it | Opens |
|---|---|---|---|---|
| **Needs a spool** | `needs_spool` | Filacrypt can't tell which spool part of a print used | Members who can update filament | The Printers page |
| **Running low** | `low_stock` | A print takes a spool below the workspace's low stock limit | Members who can view filament | The spool |
| **Check this print** | `check_print` | A print may be on the wrong spool | Members who can update filament | The spool's usage history |

**Check this print** has three possible reasons:
- the spool was changed during the print
- the printer reported another material than the spool has
- the printer restarted during the print

## How they behave

- **"Needs a spool" clears itself.** Once every part of the print has a spool, it's done for everyone.
- **"Running low" is sent once.** You hear about that spool again only after it has gone back above the limit and dropped below it once more.
- **Only prints count.** Setting a weight by hand never sends "Running low".
- **Everyone has their own copy.** Reading yours doesn't mark it as read for others.
- **They go away after 90 days.**

## Settings

Account settings has a Notifications tab with a switch for each kind. It's yours alone, and only affects new notifications.

## Not the same as live updates

| | [Live updates](Live-updates.md) | Notifications |
|---|---|---|
| **What it is** | A signal that something changed | A message for you to read |
| **Where it lives** | Nowhere. It's sent and gone | In the [database](Database.md), for 90 days |
| **If the site is closed** | You miss it, and the page loads fresh data next time | It's waiting under the bell |

They work together: when a notification is saved, a live update tells your open pages to read the list again. That's how the bell changes without a refresh. If live updates are down, the notification is still there when you come back to the tab.

## Where in the code

- The kinds, who gets them and the 90 days: [`notification-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/notification-service/index.ts)
- When they are sent: [`notify.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/workspace/util/notify.ts)
- What they say, and where they lead: [`notificationText.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/utils/notificationText.ts)
- The bell: [`NotificationBell.tsx`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/components/NotificationBell.tsx)
