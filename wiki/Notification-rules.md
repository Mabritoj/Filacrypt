# Notification rules

Only recording a print, or choosing a spool for one, can notify someone. There are three kinds. Each person gets a copy of their own in the database, and the bell reads it from there.

What people see is in the manual, under [Notifications](Notifications.md).

```mermaid
flowchart TD
    P["A print is recorded"] --> A{"Do we know<br/>every spool it used?"}
    A -->|No| N["needs_spool"]
    P --> B{"Did it take a spool<br/>below the limit?"}
    B -->|Yes| L["low_stock"]
    P --> C{"Did something<br/>look wrong?"}
    C -->|Yes| K["check_print"]
```

## The three kinds

| Kind | In the code | Sent when | Who gets it |
|---|---|---|---|
| **Needs a spool** | `needs_spool` | Part of a print has no spool | Members who can update filament |
| **Running low** | `low_stock` | A print, or choosing a spool for one, takes a spool from above the limit to below it | Members who can read filament |
| **Check this print** | `check_print` | A new print has the flag `spool_changed`, `other_material` or `restarted` | Members who can update filament |

One print gives at most one of each kind, except `low_stock`, which is one for each spool.

## How they behave

- **Names and weights are saved as they were.** Renaming the spool later doesn't change what an old notification says.
- **Once every part of a print has a spool,** its `needs_spool` is marked as done for everyone.
- **The ID is made from the kind, the moment and the subject.** So the same notification can be found again for everyone, and never doubles.
- **They expire after 90 days,** with an `expiresAt` that DynamoDB acts on. The list shows at most 100.
- **If sending fails,** the print is still saved, and the failure is logged.

## Settings

Each person has one row with a yes or no for each kind. A kind that isn't in it is on, so a new kind starts on for everyone. Settings count when a notification is made, not when it's read.

## Not the same as live updates

| | [Live updates](Live-updates.md) | Notifications |
|---|---|---|
| **What it is** | A signal that something changed | A message for you to read |
| **Where it lives** | Nowhere. It's sent and gone | In the [database](Database.md), for 90 days |
| **If the site is closed** | You miss it, and the page loads fresh data next time | It's waiting under the bell |

They work together: when a notification is saved, a live update tells your open pages to read the list again.

## Where in the code

- The kinds, who gets them and the 90 days: [`notification-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/notification-service/index.ts)
- When they are sent: [`notify.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/handlers/workspace/util/notify.ts)
- What they say, and where they lead: [`notificationText.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/utils/notificationText.ts)
- The bell: [`NotificationBell.tsx`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/components/NotificationBell.tsx)
