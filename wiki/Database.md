# Database

Everything except [3D models](How-projects-work.md#storing-a-model) is in one DynamoDB table, `filacrypt`. Each row has a `type` that says what it is, and a two-part key that decides where it is stored and how it can be found. What's in each row is on a page of its own: [Database fields](Database-fields.md).

```mermaid
flowchart TD
    U["Person"] --> N["Notifications"]
    U -->|is a member of| W["Workspace"]
    W --> S["Spools"]
    W --> P["Printers"]
    W --> R["Prints"]
    W --> C["Connections"]
    W --> J["Projects"]
    S --> E["Usage history"]
    P --> L["Slots, and what was in them"]
    J --> F["Files"]
```

## How the keys work

- **`PK`** (partition key) is the folder a row is in.
- **`SK`** (sort key) is its name in that folder, and rows are sorted by it.

DynamoDB is fast at two things: getting one row by its full key, and listing the rows of one folder whose names start the same way. For example, all spools in a workspace are:

```
PK = WORKSPACE#b1c2...   and   SK starts with SPOOL#
```

## What is stored

### In a workspace's folder: `PK = WORKSPACE#{workspaceId}`

| Type | SK | What it is |
|---|---|---|
| `WORKSPACE` | `METADATA` | Its name, owner and settings, such as the low stock limit |
| `MEMBERSHIP` | `MEMBER#{userId}` | Someone's role and permissions |
| `SPOOL` | `SPOOL#{spoolId}` | A spool: material, color, what's left, where it's loaded |
| `PRINTER` | `PRINTER#{printerId}` | A printer's name and number of slots |
| `SLOT` | `SLOT#{printerId}#{slot}` | The spool in a slot now. An empty slot has no row |
| `LOAD` | `LOAD#{printerId}#{slot}#{loadedAt}` | A spool that is or was in a slot, from when until when |
| `SLOTTAG` | `SLOTTAG#{printerId}#{slot}` | The tag a printer last read in a slot |
| `PRINT` | `PRINT#{printId}` | A print, and how much it used from each spool |
| `NEEDSPOOL` | `NEEDSPOOL#{printId}#{slot}` | Part of a print that is waiting for someone to pick its spool |
| `CONNECTION` | `CONNECTION#{connectionId}` | A plugin that may report prints. Its key is stored as a hash only |
| `PROJECT` | `PROJECT#{projectId}` | A [project](How-projects-work.md): its name, and the spools chosen for each filament |
| `PROJECTFILE` | `PROJECTFILE#{projectId}#{fileId}` | What one print file needs: filaments, parts, grams, copies, and a small picture |
| `MODELSTORAGE` | `MODELSTORAGE` | How much space the workspace's stored 3D models take |

### In a spool's folder: `PK = SPOOL#{spoolId}`

| Type | SK | What it is |
|---|---|---|
| `USAGE_EVENT` | `EVENT#{occurredAt}#{id}` | One line of its usage history: a print, or a weight set by hand |

### In a person's folder: `PK = USER#{userId}`

| Type | SK | What it is |
|---|---|---|
| `USER` | `PROFILE` | Name, username, email and preferences |
| `NOTIFICATION` | `NOTIFICATION#{createdAt}-{hash}` | One [notification](Notification-rules.md). Removed after 90 days |
| `NOTIFICATIONSETTINGS` | `NOTIFICATIONSETTINGS` | Which kinds they turned on or off |

### On its own: `PK = USERNAME#{username in lower case}`

| Type | SK | What it is |
|---|---|---|
| `USERNAME_RESERVATION` | `RESERVATION` | Keeps two people from taking the same username |

## Example: one print

You print `vase.stl` with a spool that is loaded in slot 1. It uses 42 g. These rows change together, or not at all:

| Row | What happens |
|---|---|
| `PRINT` | Added, with what each spool gave |
| `SPOOL` | 500 g becomes 458 g |
| `USAGE_EVENT` | Added: "vase.stl, 42 g, 458 g left" |

[How a print is charged](How-a-print-is-charged.md) has the rules. If the slot had been empty, there would be a `NEEDSPOOL` row instead of the last two, until someone picks the spool.

## Finding things the other way round

Two questions can't be answered by the folders above, so two indexes store the same rows under another key:

| Index | Answers | Key |
|---|---|---|
| `GSI1` | Which workspaces is this person in? | `USER#{userId}` |
| `GSI2` | Who has this email address? | `EMAIL#{email in lower case}` |

The table also has `GSI3`, `GSI4` and `GSI5`. Nothing uses them yet.

## Good to know

- **Usage history is outside the workspace's folder.** Code that reads or deletes it has to check first that the spool belongs to the workspace.
- **Slot numbers are written with two digits** (`01` to `20`) in keys, so they sort in the right order.
- **Deleting a spool** deletes its usage history too. The prints it was used in stay.
- **Removing a printer** deletes its slots and load records. Its prints stay, with the name it had.
- **A project and its files change together.** The project counts every change, and a change is only saved if nobody else's came first. Otherwise it starts over from theirs.
- **Only notifications expire.** They have an `expiresAt` date, and DynamoDB removes them a while after it. Everything else stays until someone deletes it.

## Where in the code

- The table: [`dynamodb.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/infrastructure/dynamodb.yaml)
- Every row's fields and keys: the services in [`layers/common/src/domain/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/layers/common/src/domain), one for each kind of thing
- The only code that talks to DynamoDB: [`data-layer`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/data/data-layer/index.ts)
