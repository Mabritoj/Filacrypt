# Backend service layers

How the Lambda backend is organised after the service-layer refactor (epic IRB-1). It covers every shared package in the Lambda layer: what it is, what it owns, and who uses it. For the HTTP API itself (routes, request and response shapes) see [`api.md`](api.md).

## The four tiers

Every handler is split the same way, and calls only go downwards:

```
handlers/<name>/index.ts            1. Web layer: routing, auth context, one error-mapping catch
        │
handlers/<name>/orchestrators/      2. Orchestrators: one file per route or event; coordinate services
        │
layers/common/src/domain/<x>-service   3. Domain services: business rules, validation, data shapes
        │
layers/common/src/data/<package>       4. Data tier: the only code that talks to AWS (DynamoDB, Cognito, Bedrock)
```

| Tier | Lives in | Rules |
|---|---|---|
| **Web layer** | `handlers/<name>/index.ts` | Takes the correlation ID from `correlationIdFor(event)` and runs the request inside `runWithCorrelationId` (see [Correlation IDs](#correlation-ids)), matches the route, checks its input (see [Input](#input)), makes exactly one `await handleX(...)` call, and maps errors in a single catch. No business logic, no data access. |
| **Orchestrators** | `handlers/<name>/orchestrators/handleX.ts` | One exported async function per file, named after the file. Creates its services once, at module load. Gets input that is already checked and typed. Coordinates across services (for example "check the spool belongs to this workspace, then read its usage"). Builds the response. Never imports the data tier or another orchestrator. |
| **Domain services** | `layers/common/src/domain/<x>-service/` | One class per domain. Owns that domain's keys and rules, and exports a schema for each input it takes. Throws `httpError(...)` for client-facing failures and never builds HTTP responses. Never calls another service; the one exception is a Domain Facade, which receives its services through its constructor. |
| **Data tier** | `layers/common/src/data/`: `data-layer`, `user-directory`, `assistant-model` | The only modules that create AWS SDK clients. Clients are created on first use, not at module load. |

Utilities any tier may use (errors, logging, config, token checks) are in `layers/common/src/shared/`.

The tier folder is source organisation only. Every package is published as `nodejs/node_modules/<package>/` and imported by its bare name (`from 'member-service'`), wherever its folder is, so package names must be unique across tiers.

Pure helpers that need no AWS go in `handlers/<name>/util/` (for example the table of what each route takes, the steps the chat shows, the sign-in email template). Handlers with no domain data (Cognito triggers, health) have no service tier: just orchestrators and `util/`.

`handlers/__tests__/architecture.test.ts` enforces these rules for every handler and service, new ones included, so a layering mistake fails the build rather than reaching review.

## Input

What a request sends is checked in one step, before any orchestrator runs:

1. A service exports a Zod schema for each input it takes, next to the code that uses it (`newSpoolSchema` in spool-service), built from the fields and limits in `input-validation`.
2. `handlers/<name>/util/inputs.ts` lists every route with the schema of its query and body, `{}` for nothing, and what each name in a path can hold.
3. The web layer calls `read('PATCH /workspaces/{workspaceId}/spools/{spoolId}')` in that route's branch. It gets the path, query and body checked and typed, or a 400 is thrown that lists everything wrong with all three.

An orchestrator never sees a raw body. What depends on saved data (is this printer in the workspace, does the new weight fit the full weight that is saved) stays in the service, which throws the same kind of 400 with `invalidInput`.

`handlers/__tests__/inputs.test.ts` fails when a route in `template.yaml` has no entry, a body or part of one takes unknown fields, or a text, list or number has no limit. The website has the same limits in `website/src/utils/limits.ts`; `website-contract.test.ts` compares the two files.

## Single-table key layout

All DynamoDB data is in one table (`TABLE_NAME`). The services below each own part of it:

| Item | PK | SK | Owner |
|---|---|---|---|
| Workspace settings | `WORKSPACE#{workspaceId}` | `METADATA` | workspace-service |
| Membership | `WORKSPACE#{workspaceId}` | `MEMBER#{userId}` | member-service |
| Spool | `WORKSPACE#{workspaceId}` | `SPOOL#{spoolId}` | spool-service |
| Printer | `WORKSPACE#{workspaceId}` | `PRINTER#{printerId}` | printer-service |
| What is in a slot now | `WORKSPACE#{workspaceId}` | `SLOT#{printerId}#{slot}` | printer-service |
| What was in a slot, and when | `WORKSPACE#{workspaceId}` | `LOAD#{printerId}#{slot}#{loadedAt}` | printer-service |
| Print | `WORKSPACE#{workspaceId}` | `PRINT#{printId}` | print-service |
| Part of a print that needs a spool | `WORKSPACE#{workspaceId}` | `NEEDSPOOL#{printId}#{slot}` | print-service |
| The tag last read in a slot | `WORKSPACE#{workspaceId}` | `SLOTTAG#{printerId}#{slot}` | printer-service |
| Connection | `WORKSPACE#{workspaceId}` | `CONNECTION#{connectionId}` | connection-service |
| Project | `WORKSPACE#{workspaceId}` | `PROJECT#{projectId}` | project-service |
| A project's file | `WORKSPACE#{workspaceId}` | `PROJECTFILE#{projectId}#{fileId}` | project-service |
| Space taken by stored models | `WORKSPACE#{workspaceId}` | `MODELSTORAGE` | project-service |
| Usage event | `SPOOL#{spoolId}` | `EVENT#{occurredAt}#{id}` | usage-service; print-service writes the ones for prints |
| User profile | `USER#{userId}` | `PROFILE` | user-service |
| Notification | `USER#{userId}` | `NOTIFICATION#{createdAt}-{hash}` | notification-service |
| Notification settings | `USER#{userId}` | `NOTIFICATIONSETTINGS` | notification-service |
| Username reservation | `USERNAME#{lowercased username}` | `RESERVATION` | user-service |

Slots are numbered from 1 and zero-padded in keys (`01` to `16`), so they sort in order.

Indexes:
- **GSI1** maps a user to their workspaces (`GSI1PK = USER#{userId}`, `GSI1SK = WORKSPACE#{workspaceId}`). It is written on every membership.
- **GSI2** finds a user by email (`GSI2PK = EMAIL#{lowercased email}`, `GSI2SK = PROFILE`). It is written on the profile.

Usage events are keyed by spool, **outside** the workspace partition. Anything that reads or deletes them must first prove the spool belongs to the caller's workspace.

---

## Domain services

### workspace-service

**Workspace settings, ownership transfer and whole-workspace deletion.**

- **Owns:** the `METADATA` item, and the default settings (`WORKSPACE_DEFAULTS`: low-stock threshold 200 g, diameter 1.75 mm, empty spool 215 g) that are filled in for older workspaces that predate them.
- **Main methods:**
  - `getWorkspace`, `getWorkspaceName`
  - `updateWorkspace`: with nothing to change, it is a plain read.
  - `transferOwnership(workspaceId, newOwnerId)`: **one transaction** that sets `ownerId` and makes the new owner's membership `role: owner`. The two must never diverge, because the authorizer reads the membership, not `ownerId`.
  - `loadPartition`, `deletePartition`: read and batch-delete every item under a workspace.
- **Used by:** workspace (GET/PATCH workspace), tool-service (names and the low-stock threshold), account-service.

### spool-service

**Spool inventory: CRUD, search and totals.**

- **Owns:** `SPOOL#` items, the `Spool` type (it matches the website's), and the colour-family matching (`color-family.ts`: a hex colour becomes black, red, blue and so on).
- **Main methods:**
  - `listSpools`, `getSpool`: scoped to a workspace, so a spool from another workspace reads as not found.
  - `createSpool`
  - `updateSpool`: `null` clears an optional field, and `updatedAt` is always bumped on a real write. Returns the spool as it is now and as it was just before. A new weight also sets `weighedAt`, so a print from before it isn't subtracted.
    With the weight the caller expects the spool to have, it's a 409 `WEIGHT_CHANGED` if a print changed it meanwhile. An edit of only the weight left or only the full weight (or one of the two nozzle temperatures) is compared with the other in the write itself, and is a 400 when it doesn't fit.
  - `findByTags`: the one spool with each OpenPrintTag instance UUID.
  - `deleteSpool`: refuses a spool that is in a printer, so no slot is left holding a spool that is gone. The orchestrator unloads it first.
  - `searchSpools(workspaceId, filters, lowStockThresholdG?)`:
    - material type, status and tag are filtered in DynamoDB;
    - colour, brand, name, location and diameter are filtered in code;
    - low stock means strictly below the threshold.
  - `summarizeSpools(workspaceId, lowStockThresholdG)`: spool count, grams remaining, brand count, low-stock count, and a count and the grams remaining per material.
- **Used by:** workspace (spool routes), projects (`findExisting`), tool-service.

### printer-service

**Printers, and which spool is in which slot.**

- **Owns:** `PRINTER#`, `SLOT#`, `LOAD#` and `SLOTTAG#` items, and a spool's `loadedInPrinterId` and `loadedInSlot`.
- **Loading is one transaction.** What is in a slot is written down in the slot, on the spool (with its status) and in a dated load record. Loading may also move the spool out of another slot and unload the spool that was there. Every write is conditional on what was read, so two people changing one slot can't leave a spool in two places: the second gets a 409 `SLOT_CHANGED`. That is why this service writes to `SPOOL#` items, which are otherwise spool-service's.
- **Load records** say what was in a slot at any time in the past. They answer "used in this slot before", and which spool a print that is reported late was using.
- **Main methods:**
  - `listPrinters` (with their loaded slots), `listPrinterIds`, `getPrinter`, `createPrinter`
  - `updatePrinter`: 409 `SLOTS_IN_USE` if a slot that would go has a spool.
  - `deletePrinter`: unloads its spools in the same transaction, then deletes its load records.
  - `getSlot`: what is in a slot, and the last 10 spools before it.
  - `loadSpool`, `unloadSlot`: take the spool the caller expects to find there, so an outdated page can't undo someone else's change.
  - `loadByTag`: the spool whose tag a printer read, or an empty slot when it isn't clear which that is. It remembers the tag, so reading it again never takes out what someone put there since.
  - `unloadSpool(spoolId)`: from whichever slot it is in.
  - `spoolsInSlot(printerId, slot, from, to)`: the spools that were there between two moments, from the load records.
- **Used by:** workspace (printer and connection routes; DELETE spool; POST print), tool-service.

### print-service

**What prints used, and of which spool.**

- **Owns:** `PRINT#` and `NEEDSPOOL#` items, and the rows prints add to a spool's history.
- **A print is one transaction:** the print itself, the new weight of every spool it used, a row in each one's history, and the slots that need a spool. It only goes through if no print with that ID exists and every weight is still what was read; if a weight moved, it reads again and starts over. So a print never counts twice, and a weight someone just set is never overwritten. That is why this service writes to `SPOOL#` and `EVENT#` items, which are otherwise spool-service's and usage-service's.
- **Weighing wins.** A print that ended before the spool's `weighedAt` gets a row but isn't subtracted: the scale already saw it.
- **Lengths** are weighed with the spool's diameter and density, or the usual density of its material (`filament.ts`).
- **Main methods:**
  - `recordPrint(workspaceId, input, printer, spoolsInSlots, recordedBy, connectionName?)`: returns the print, whether it is new, and what it did to each spool's weight. The orchestrator finds the spools first, through spool-service (tags) and printer-service (load records).
  - `assignSpool`: chooses a spool for a slot that needs one, or moves all or part of a slot to another spool. 409 `PRINT_CHANGED` when someone else was first.
  - `getPrint`, `listWaiting`, `listPrints` (all of a workspace, the latest first)
  - `stopWaiting(printerIds)`: forgets what these printers still have waiting, when they are left out.
- **Used by:** workspace (print routes; PATCH connection), tool-service.

### connection-service

**Services that act for a workspace with a key instead of a person.**

- **Owns:** `CONNECTION#` items.
- **The key** is `filacrypt_{connectionId}_{256-bit secret}`. It is returned once by `createConnection`; only the secret's SHA-256 hash is stored. The path names the workspace and the key names the connection, so checking one is a single read. Nothing is cached, so a deleted connection stops at once. The key is never logged.
- **Which routes accept one** is in the authorizer's `ROUTE_REQUIREMENTS` (`connections: true`, or `connectionItself`). The default is no. The workspace handler then gets `connectionId` and `connectionName` instead of `userId` and `role`.
- **Matching:** a connection uses its own IDs for printers, and `matchPrinter` says what one stands for: `waiting`, `matched` to a Filacrypt printer, or `left_out`. What it reports (`seen`) and what people choose (`matches`) are separate attributes, so neither overwrites the other. Removing a printer needs no change here: a match with a printer that is gone counts as left out.
- **Main methods:** `verifyKey`; `createConnection`, `listConnections`, `updateConnection`, `deleteConnection`; `reportPrinters`, `matchPrinter`, `markUsed`, which also write down when it was last used.
- **Used by:** permission-authorizer (`verifyKey`), workspace (connection routes; GET printers, PUT and DELETE slot, POST print).

### project-service

**Print files, what they need, and the spools chosen for it.**

- **Owns:** `PROJECT#`, `PROJECTFILE#` and `MODELSTORAGE` items. A file is what the browser read from it; the 3MF itself is model-service's.
- **The space models take** is a total per workspace. It changes in the same transaction as the files, so it stays right whoever adds or removes one. `requireRoomFor` is the one place that knows the limit: it's asked before an upload starts, and again when the model is saved.
- **A project and its files change together.** The project has a `version`, and every change is one transaction that only goes through if it is still what was read. Otherwise it starts over from what is there now, and after a few times it answers 409 `PROJECT_CHANGED`. So two people changing one project both get their change, and a filament that is corrected changes in every file or in none.
- **A filament is its color and material**, not its number in a file: files that need the same one share its spools. Correcting one into another makes them one, and a choice goes when the last file that needs it does.
- **Main methods:** `listProjects` (without the pictures of files), `getProject`, `createProject`, `renameProject`, `deleteProject`; `addFile`, `updateFile`, `deleteFile`; `changeFilament`; `findFile`, `setModel`, `requireRoomFor`. What removes files returns them, so their models can go too.
- **What a project needs** is worked out from its files: on the website for its pages (`features/projects/needs.ts`), and by `projectNeeds` and `printProgress` in `needs.ts` here for the assistant. `handlers/__tests__/project-needs.test.ts` checks that both say the same.
- **Used by:** projects, tool-service. Its orchestrators check through spool-service that a chosen spool exists.

### model-service

**The 3MF files people look at in 3D**, in a private bucket through model-store.

- **Owns:** the bucket's keys: `workspaces/{workspaceId}/projects/{projectId}/{fileId}`, and the same under `pending/` until an upload is finished. A key is always made from the checked workspace and a saved file, never taken from a request.
- **Files never pass through a Lambda.** `startUpload` gives the browser a form for one file of exactly one size, and `linkTo` a link to download one. Both stop working after minutes.
- **`finishUpload`** moves an upload to its place and measures it. S3 deletes what stays in `pending/` after a day. If saving it on the file then fails, the orchestrator looks whether it was saved after all before it deletes the model.
- **`remove`** never throws: the project has already changed, so a model that couldn't be deleted is logged. `removeWorkspace` does throw, so that Lambda tries again.
- **Used by:** projects, model-cleanup (`removeWorkspace`).

### live-update-service

**Tells people's open pages that something changed**, so they can read it again.

- **Owns:** no items. It sends through live-channel.
- **Only a doorbell.** A message says what kind of change it was and the IDs it touched, never a name or a weight. The page reads the change through the API, which checks who may see it.
- **`tell(userIds, workspaceId, change)`** sends one message to each person's own channel, with the request's ID so the page that made the change can skip it. It never throws: the change is already saved, so what couldn't be sent is logged.
- **Who hears it** is up to the caller. `announce` in the workspace and projects handlers (`util/announce.ts`) reads the members each time, so someone who was removed hears nothing more. Every orchestrator that changes a spool, printer, slot, print or project calls it once, after saving.
- **Changes:** `spool.changed`, `printer.changed` (also what is in its slots) and `print.changed`, which says in `waitingChanged` whether the list of prints that need a spool changed too, and `project.changed`. `notification.changed` goes only to the people whose own list changed.
- **Used by:** workspace, projects.

### notification-service

**What people are told about, each in their own list.**

- **Owns:** `NOTIFICATION#` items and the settings, and the rules for what is worth telling (`notificationsForPrint`, `notificationsForLowStock`, `AUDIENCE`).
- **Everyone has their own copy**, so what one person has read says nothing about the others. An ID is made from the kind, the moment and the print or spool, so it is the same in every list: `finish` finds them all without a lookup, and making one twice changes nothing.
- **DynamoDB removes them after 90 days** (`expiresAt`, the table's time to live). That can take it a few days, so `list` leaves out what has expired.
- **Main methods:** `create(notification, userIds)` skips who turned that kind off; `finish(id, ...)` marks one as dealt with for everyone; `list`, `markRead`, `getSettings`, `updateSettings`; `deleteForUser`, `deleteFromWorkspace`.
- **Who gets one** is decided in the workspace handler's `util/notify.ts`, from the members and what each may do. It runs after a print is saved, tells the pages of who got one through live-update-service, and never fails the request.
- **Used by:** workspace (POST print, PUT print spool, PATCH connection, DELETE member), identity (`/me/notifications`, `/me/notification-settings`), account-service.

### member-service

**Workspace membership, roles, filament permissions and the access rules.**

- **Owns:** `MEMBER#` items, GSI1 (user to workspaces), GSI2 lookups (user by email), the `Role` and `FilamentPermissions` types, and the access rules.
- **Access rules:** pure functions, shared by the authorizer, chat and tool-service so each rule exists once:
  - `isOwnerOrAdmin(member)`
  - `hasFilamentPermission(member, action)`: owner and admin always have it; a `member` needs the flag set to exactly `true`.
  - `canRemoveMember(caller, target)`: the owner anyone but themselves, an admin only plain members.
- **Main methods:**
  - `getMember`: a consistent read, so a removal or a change of access counts from the next request.
  - `assertFilamentPermission`: throws 403 `FORBIDDEN`.
  - `listMembers`: joins each membership with its profile name and email, reading the profiles in **one batch** per 100 members.
  - `listWorkspaceIdsForUser`, `listMemberRecords`
  - `findUserByEmail`
  - `addMember`: 409 `ALREADY_MEMBER` if the user is already a member.
  - `updateMemberRole`: refuses to change the owner's role, with a 400.
  - `updateMemberPermissions`
  - `removeMember`: 404 when the target isn't a member, 403 when they're the owner.
  - `removeMembership`: an unconditional delete, used when a user leaves.
- **Used by:** workspace (member routes, and the caller's permissions on GET/PATCH workspace), permission-authorizer, chat, tool-service, account-service.

### usage-service

**Usage history per spool: prints, and weights set by hand.**

- **Owns:** `SPOOL#{spoolId}` / `EVENT#...` items. print-service adds the rows for prints, in the transaction that saves the print.
- **Main methods:**
  - `recordWeight({ workspaceId, spoolId, remainingWeightG, previousWeightG?, loggedBy })`: adds one event, after the caller has saved the weight to the spool.
  - `listUsageEvents(spoolId)`: oldest first. What was left after each event is worked out on every read, so a print that arrives late or moves to another spool corrects the ones after it.
  - `deleteForSpool(spoolId)`

  Callers must confirm the spool belongs to the workspace first (see the key layout above).
- **Used by:** workspace (POST and PATCH spool record the weight; GET spool usage; DELETE spool removes the spool's history too), tool-service (`get_spool_history`), account-service.

### user-service

**User profiles, preferences, sign-up and sign-in removal.**

- **Owns:** `USER#` profile items, `USERNAME#` reservations, GSI2 (email index), and the default and allowed preference values.
- **Main methods:**
  - `getProfile(userId, { consistent })`, `getUsername`, `getDisplayName`
  - `updatePreferences`: changes only the preferences that are sent.
  - `ensureEmailIndex`: back-fills GSI2 for profiles created before it existed. Runs on every app load, and does nothing for a user who hasn't signed up.
  - `assertUsernameAvailable` (409 `USERNAME_TAKEN`)
  - `provisionUser`: **one transaction** that creates the profile, the user's first workspace, their owner membership and the username reservation. It reports `alreadyProvisioned` if a concurrent sign-up won.
  - `deleteSignIn`: removes the Cognito user, through user-directory.
  - `deleteProfile`: the profile and the username reservation in **one transaction**, so a username is never left taken.
- **Used by:** identity, account-service.

### account-service (Domain Facade)

**Everything that spans a whole account: the user plus all their workspaces.**

One of the two services allowed to use other services; the other is tool-service. member-service, workspace-service, usage-service, user-service, notification-service and the start of the model cleanup are **passed in through its constructor**, defaulting to real instances, so the dependency is explicit and each can be replaced in tests. It coordinates; every write still goes through the service that owns the data.

- **Main methods:**
  - `getUserAndWorkspaces(userId)`: the profile and the workspace IDs, read in parallel. It answers GET `/me` and sign-up.
  - `getDeletionImpact(userId)`: the owned workspaces that have other members, and so need a "reassign or delete" decision before the account can go.
  - `toResolutions(impact, supplied)`: checks those decisions against the members there are. 400 `RESOLUTION_REQUIRED`, with the workspace IDs still missing one, or 400 for a bad `newOwnerId`.
  - `deleteAccountData(userId, resolutions)`: leaves, deletes or hands over each workspace, then deletes the notifications and the profile. It is not one transaction: each step is its own write, and the profile goes last so a retry resumes. The stored models of a deleted workspace are cleared up by the `model-cleanup` function, which is started before the workspace's own items go. See IRB-20 for the planned move to an asynchronous, event-driven deletion.
- **Used by:** identity.

### tool-service (Domain Facade)

**The tools an AI model may call, whoever passes the call on.** Today that is the chat. They say nothing about the chat, so another app can use them as they are. The chat's own tool, `show_cards`, which chooses the spools and projects to show as cards, is in the handler (`handlers/chat/util/showCards.ts`).

- **Owns:** `TOOL_DEFINITIONS` (names, descriptions and schemas, in `definitions.ts`), the check of what a model sends (`input.ts`), what a model gets to see of a record (`answers.ts`), and days as they are where the person is (`days.ts`). It uses the services that have the data, passed in through its constructor.
- **Main method:** `run(name, input, { userId, openWorkspaceId, timeZone })` returns `{ result, workspaceId, spoolIds, projectIds }`. The last two are the spools and projects the result has the ID of. The caller comes from a checked sign-in, never from a model.
- **Which workspace:** the model may name one with `workspaceId`; without it, the open one. Before anything in it is read, `run` checks that the person is in it with the Read permission, on **every** call. A tool only gets `scope.workspaceId`, so it can't look anywhere else. `handlers/__tests__/tools.test.ts` checks this for every tool.
- **What a model gets wrong goes back to it** as `{ error }`: input it can't use, an unknown tool, a workspace the person may not see. That last one reads the same for a workspace that doesn't exist.
- **Every tool only reads.**
- **Used by:** chat.

### assistant-service

**The chat assistant: which model answers, what it is told, how long it may answer.**

- **Owns:** the Bedrock model ID (Claude Haiku 5.5, through the `us.` inference profile), the system prompt, the effort (`low`: it looks things up, it doesn't solve puzzles) and the token limit (8192, which also covers its thinking).
- **The model ID is pinned in three places.** The ChatFunction IAM policy in `template.yaml` and the permissions boundary (`codepipeline/iam/webapp-boundary-policy.json`) allow exactly this inference profile, so changing the model means changing all three. The boundary is published by hand.
- **Main method:** `streamTurn(messages, tools, context, onText)` streams one model turn and returns the finished turn. `context` is what is true for this question only, such as the date. It comes after the prompt, so the prompt and the tools can be cached. The model client is passed in through the constructor.
- **Not here:** the conversation loop is in the chat handler (`orchestrators/handleChat.ts`), and the tools are in tool-service.
- **Used by:** chat.

---

## Data tier

### data-layer

**The only DynamoDB client.** `getMainTable()` returns a table accessor; callers never see the table name or an SDK command.

- `get`, `put`, `update` (returns the `Attributes` the update produced), `delete`.
- `query`: follows `LastEvaluatedKey` to the end, so results are never silently cut off at 1 MB.
- `queryFirst` with a `Limit`: at most the first so many items, for reading the newest few of many.
- `transactWrite(operations)`: an all-or-nothing write of up to 100 operations. Cancelled only because another write was under way on one of its items, it is tried again.
- `batchGet(keys, options)`:
  - reads 100 keys per call, each key once (DynamoDB rejects duplicates);
  - retries unprocessed keys with backoff;
  - never returns a silently partial result.
- `batchDelete(keys)`: deletes 25 per call, retrying unprocessed items with exponential backoff (50, 100, 200, 400 ms with jitter). It throws rather than leave items behind.
- Helpers:
  - `isConditionalCheckFailed(err)`
  - `transactionCancellationCodes(err)`: which operation of a cancelled transaction failed.
  - `isTransactionOutdated(err)`: a transaction was cancelled because what it was based on has changed.

### user-directory

**The only Cognito client.** `deleteUser(userId)` removes a user from the user pool. `USER_POOL_ID` is read on first use, so functions that import it without deleting anyone don't need it set.

### live-channel

**The only sender of live updates.** `sendToUser(userId, message)` publishes one message to the channel `/users/{userId}` of AppSync Events (`infrastructure/live-updates.yaml`) over HTTPS. AWS has no SDK client for that call, so it's signed with aws-signature. It gives up after 2 seconds. `EVENTS_URL` is read on first use.

### model-store

**The only S3 client**: `uploadForm`, `downloadLink`, `move`, `remove` and `removeFolder`, on the bucket in `MODELS_BUCKET` (`infrastructure/models.yaml`). It calls S3 over HTTPS, signed with aws-signature: the SDK's S3 client would add several megabytes to the layer for five simple calls.

### background-work

**Starts a function without waiting for it.** `startModelCleanup(workspaceId)` hands over to `MODEL_CLEANUP_FUNCTION`. Lambda keeps the request and tries twice more if the function fails.

### assistant-model

**The only Bedrock client** and the only importer of `@anthropic-ai/bedrock-sdk`. `getAssistantModel().streamTurn(request, onText)` streams a turn, passing each text delta to `onText` and returning the complete turn. `AWS_REGION` is read on first use.

The Bedrock SDK is about 2 MB and sits in the shared layer, even though only chat uses it. That was a deliberate choice: one layer is simpler, and only chat ever loads it. The layer's `package.json` pins the Bedrock SDK's AWS clients (`overrides`) to the same release as the DynamoDB and Cognito clients, so the layer ships one AWS SDK core. Check the layer lockfile when updating it.

---

## Shared utilities

| Package | What it is |
|---|---|
| **domain-errors** | The error contract between services and web layers. `httpError(status, code, message, details?)` creates a client-facing error. The web layer's single catch turns it into a response with http-response's `errorResponse`. Errors are recognised by shape, not by class, so they still work across the separate bundles. Any other error becomes a generic 500, so no internal detail reaches the client. |
| **input-validation** | Checks what a request sent; see [Input](#input). `inputReader(params, routes)` reads a request by a handler's table, `parseInput(schema, value)` checks one value, and `invalidInput(problems)` is the same 400 for a check that needed saved data. Also the shared fields (`text`, `identifier`, `moment`, `currency`, ...) and `LIMITS`, every limit in one place. The only importer of Zod. `isIdentifier(value)` is the yes-or-no version for the permission authorizer. The chat handler checks its request with it in `util/input.ts`, and tool-service what a model sends. |
| **logger** | Structured JSON logs. `createLogger(service)` returns a logger created once per module. Every line carries the current request's correlation ID automatically: the web layer starts the request with `runWithCorrelationId(id, fn)` (Node's `AsyncLocalStorage`), and `currentCorrelationId()` reads it. |
| **env-config** | `requireEnv(name)`: an environment variable, or an error that names the missing one. Read on first use, so a function only needs what it uses. |
| **aws-signature** | Signs calls to AWS (Signature Version 4) for what has no SDK client in the layer: `signedHeaders` for a request, `signedLink` for a link to download, `signedForm` for an upload from a browser. Tested against AWS's own SDK. |
| **dynamo-utils** | `omitDynamoKeys(item)`: strips `PK`, `SK` and `type` before an item leaves a service. It has no SDK of its own (data-layer has the only one). |
| **http-response** | Every HTTP response: `success`, `noContent`, `requestError` (the error envelope), `errorResponse` (whatever a route threw) and `statusSummary` (for "Request completed"). For web layers and orchestrators; services raise domain errors instead. |
| **event-utils** | `getUserId(event)` (the JWT `sub`), `parseJsonBody(body)` (a 400 unless it's a JSON object), and `correlationIdFor(event)` (API Gateway's request ID) for API Gateway and Function URL events. |
| **workspace-auth** | Cognito **ID-token verification only**: `verifyBearerToken(header)` returns the user ID, or throws `UnauthorizedError`. Used by the two functions that check tokens themselves: the permission authorizer and the chat Function URL. Membership and permission rules are in member-service. |

---

## Correlation IDs

One ID per API call, owned by the backend. The website neither creates nor sends one.

- **Where it comes from.** `correlationIdFor(event)` returns API Gateway's `requestContext.requestId`. API Gateway assigns it once per call and gives the **same** value to the permission authorizer and to the function that serves the call. An incoming `x-correlation-id` header is ignored, so a caller can't choose it. Chat's Function URL events carry a request ID too. The Cognito trigger's events have none, and neither has a run of model-cleanup, so those generate a UUID per invocation.
- **How it reaches every log line.** Each web layer runs the request inside `runWithCorrelationId(correlationId, ...)`. Every `createLogger` line written during it (web layer, orchestrator, any domain service, reads and writes, across `await` and `Promise.all`) carries `correlationId` automatically. Services take no `correlationId` parameter, and no log call sets it by hand. `handlers/__tests__/architecture.test.ts` enforces both, and `identity/__tests__/correlation.test.ts` proves it end to end.
- **Where callers see it.**
  - Lambda responses: `X-Correlation-Id` (success, errors, and chat's stream headers).
  - API Gateway: returns the same value as `apigw-requestid` on every response, including the 401s and 403s no Lambda produced.
  - The browser can't read these headers without `Access-Control-Expose-Headers`. The API's CORS settings expose `X-Correlation-Id`: live updates carry the ID of the request that caused them, and the website skips those about its own requests.
- **The authorizer logs every decision.** One line per call, under the same ID as the handler's lines:
  - `Request authorized` (info, with the role);
  - `Request denied` (warning, with a `reason`): `INVALID_TOKEN`, `MISSING_WORKSPACE`, `MALFORMED_ID` (a `workspaceId` or `userId` that can't be one of ours, with the `parameter`'s name), `UNKNOWN_ROUTE`, `NOT_A_MEMBER`, `ROLE_REQUIRED`, `FILAMENT_PERMISSION_MISSING`, `MISSING_TARGET_USER`, `CANNOT_REMOVE_OWNER`.

  The client still gets a plain 403, and the token is never logged.
- **API Gateway access logs** (`/aws/apigateway/<stack>-http-api-access`, 30 days): one JSON line per call, with `correlationId` set to the same request ID. They are the only record of calls that never reach a Lambda.

**What a call logs: every layer, entry and finish.** Each layer a call passes through writes a start line and a finish line, so one correlation ID shows the whole path, nested in order:

| Layer | Lines | Written by |
|---|---|---|
| web | `Request started` (method, path / routeKey / triggerSource) and `Request completed` (status, `durationMs`) | `traceRequest` in each `index.ts` |
| orchestrator | `handleX started` / `handleX finished` | `traceAsync` wrapping each exported `handleX` |
| service | `SpoolService.getSpool started` / `... finished`, for every method (reads included) | `traceMethods(Class, logger, 'Class')` after each service class |
| data | `dynamodb.get started` / `... finished` (every table operation), `cognito.adminDeleteUser`, `appsync.publish`, `s3.move`, `lambda.startModelCleanup`, `bedrock.streamTurn` | `traceAsync` in data-layer, user-directory, live-channel, model-store, background-work, assistant-model |

- **Fields on every trace line:** `layer`, `step` and `phase` (`start` or `end`).
- **Fields on finish lines:** `outcome` (`ok` or `error`) and `durationMs`, plus `errorName` and `errorMessage` on errors.
- **Where errors are logged:** a failure shows as `outcome: error` on every layer it passes through, at info level. The web layer is the one place that logs it at error level, so it appears once.
- **Business lines in between:** the authorizer's decision with its reason; the change lines ("Spool created", ...); chat's "Chat tool called" and "Chat answered". The user's chat messages and the model's text are never logged.
- **Enforced:** `handlers/__tests__/architecture.test.ts` fails if a web layer, an orchestrator, a service class or a data-tier package stops tracing.

A typical call writes 10 to 20 lines.

**Seeing a call's path.** Add `| filter ispresent(phase)` to the query below to show only the trace lines. Add `| filter phase = "end" | sort durationMs desc` to see where the time went.

**Finding one call everywhere.** In CloudWatch Logs Insights, select the access-log group and the function log groups, then run:

```
fields @timestamp, @log, service, level, message, reason, status
| filter correlationId = "<apigw-requestid or X-Correlation-Id>"
| sort @timestamp asc
```

---

## Which handler uses what

| Handler | Entry point | Orchestrators | Services | Data tier (through services) |
|---|---|---|---|---|
| **workspace** | 28 API routes behind the permission authorizer | 28 | workspace, spool, printer, print, connection, member, usage, live-update, notification | data-layer, live-channel |
| **identity** | `/me`, `/me/deletion-impact`, `/me/notifications`, `/me/notification-settings`, `/user/setup` (Cognito JWT authorizer) | 9 | account (facade), user, notification | data-layer, user-directory, background-work |
| **projects** | 12 API routes behind the permission authorizer | 12 | project, model, spool, member, live-update | data-layer, model-store, live-channel |
| **chat** | Lambda Function URL, streaming NDJSON | 1 (`handleChat`) | assistant, member, tool (facade) | data-layer, assistant-model |
| **permission-authorizer** | HTTP API Lambda REQUEST authorizer | 2 (`handleAuthorize` for people, `handleAuthorizeConnection` for a connection's key) | member, connection | data-layer |
| **model-cleanup** | Started by identity when a workspace is deleted | 1 (`handleRemoveModels`) | model | model-store |
| **cognito-triggers** | Cognito `CustomMessage` trigger | 1 (`handleSignInCodeMessage`) | none | none |
| **health** | `GET /health` (public) | 1 (`handleHealthCheck`) | none | none |

## Adding a shared package

Create `layers/common/src/<tier>/<name>/` with an `index.ts` and a `package.json` whose `name` is the folder name and `main` is `index.js`. Pick the tier by what the package does: `domain/` for a domain service, `data/` if it creates an AWS client, `shared/` for a utility.

Two things find it automatically:

- **`layers/common/Makefile`** builds every `src/<tier>/<package>/index.ts` into `nodejs/node_modules/<package>/`, with every other layer package marked external (so no package carries a copy of another), and fails the build if two tiers use the same package name.
- **`jest.config.cjs`** maps every package's bare name to its source the same way.

Two places still need editing:

1. **`tsconfig.json`**: `paths` (TypeScript can't compute these; they're grouped by tier).
2. **`template.yaml`**: the `External` list of every function that **directly** imports it. Otherwise esbuild bundles a second copy into that function. Packages reached only through another layer package don't need listing.

The architecture tests read each package's tier from its folder (`handlers/__tests__/sources.ts`): anything in `data/` may only be imported by services, and every `*-service` must be in `domain/`. Nothing has to be registered: a new handler or package is covered as soon as its folder exists.
