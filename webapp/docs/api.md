# Filacrypt API

Backend API reference. For the formal machine-readable version (schemas, exact types, importable into Postman/Insomnia/codegen), see [`openapi.yaml`](../openapi.yaml).

- **Base URL:** `https://api.filacrypt.com`
- **Auth:** every route except `/health` requires `Authorization: Bearer <Cognito ID token>`. Five also accept a [connection's key](#connections)
- **Content type:** `application/json` throughout
- **Assistant:** the chat streams its answers from its own address, `https://filacrypt.com/chat`; see [Chat](#post-chat)

## Authentication

There's no username/password on this API — sign-in is passwordless, via Cognito's native email-OTP `USER_AUTH` flow: the frontend calls `signIn()` with the user's email (AWS Amplify), Cognito emails an 8-digit code, and `confirmSignIn()` submits it. The resulting **ID token** (not the access token) is what gets sent as the bearer token; API Gateway's JWT authorizer validates it against the Cognito user pool before a request ever reaches a Lambda, and the token's `sub` claim identifies the caller to every handler — this validation is identical regardless of how the token was issued.

A request without a token never reaches application code: API Gateway returns `401` itself. So does an invalid or expired token on `/me` and `/user/setup`. On `/workspaces/...` routes, where our own authorizer checks the token, an invalid or expired one is a `403`.

### Connections

A service that acts for a workspace without a person, such as a Prusa Connect plugin, can't sign in with an email code. An owner or admin adds a connection for it (`POST .../connections`) and gives it the key from the answer, which it sends as `Authorization: Bearer filacrypt_...`. A key is good for its own workspace, until the connection is deleted, on these routes only:

- `PUT .../connections/{connectionId}/printers`: say which printers it sees
- `GET .../printers`
- `PUT` and `DELETE .../printers/{printerId}/slots/{slot}`
- `POST .../prints`

The website doesn't show the bare key but a **connection code** to paste: base64url of `{ "api": "https://api.filacrypt.com", "workspaceId": "...", "key": "filacrypt_..." }`.

**A connection uses its own IDs for printers**, in the `printerId` of a print and in the path of a slot. People match each printer it reported to a Filacrypt printer once, or leave it out:

| The printer is | A print | A slot |
| --- | --- | --- |
| never reported | `404`: report it, then try again | `404` |
| `waiting` for someone to match it | recorded; slots without a known tag need a spool | nothing happens |
| `matched` | recorded on that printer | changed on that printer |
| `left_out`, or its Filacrypt printer was removed | `200` with `"print": null`: ignored, don't send it again | nothing happens |

## Response conventions

**Success:** always a single JSON object with one named top-level key matching the resource — `{ "user": {...} }`, `{ "workspace": {...} }`, `{ "spools": [...] }`. Never a bare array or scalar at the top level, even for list endpoints.

**Error:** always the same envelope, regardless of endpoint or status code:

```json
{ "error": { "code": "NOT_FOUND", "message": "Workspace not found" } }
```

`code` is one of: `VALIDATION_ERROR` (400), `RESOLUTION_REQUIRED` (400), `NOT_FOUND` (404), `METHOD_NOT_ALLOWED` (405), `USERNAME_TAKEN` (409), `ALREADY_MEMBER` (409), `SLOT_CHANGED` (409), `SLOTS_IN_USE` (409), `WEIGHT_CHANGED` (409), `PRINT_CHANGED` (409), `PROJECT_CHANGED` (409), `PROJECT_FULL` (409), `FILAMENT_CHANGED` (409), `STORAGE_FULL` (409), `MODEL_STORED` (409), `MODEL_NOT_UPLOADED` (409), `INTERNAL_ERROR` (500). `RESOLUTION_REQUIRED` adds a `workspaceIds` list to `error`. `VALIDATION_ERROR` adds `fields`: every wrong field as `{ "field", "message" }`, at most 50. It's left out when no field is to blame, such as for a body that isn't JSON.

A `401`, `403` or `429` is the exception: API Gateway sends those itself, as `{ "message": "..." }`.

**Request limit:** the whole API takes 100 requests a second, with bursts of 200. The limit is shared by everyone, not per caller. Anything over it is a `429`: wait a moment, then try again.

**What a request sends** is checked before anything is read or saved. Every route has one description of what its path, query and body can hold, and anything else is a `400` that lists all that is wrong at once:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "brand can't be blank; netWeightG must be above 0; colour isn't a known field",
    "fields": [
      { "field": "brand", "message": "can't be blank" },
      { "field": "netWeightG", "message": "must be above 0" },
      { "field": "colour", "message": "isn't a known field" }
    ]
  }
}
```

- A field the route doesn't know is wrong, so a typo is never dropped in silence.
- A route that takes no query or no body doesn't look at one that is sent anyway.
- Outer spaces of a text are removed, and a required text can't be blank.
- A body has to be a JSON object.

**Tracing:** every response a handler sends has an `X-Correlation-Id` header, the ID all of that request's log lines carry.

### Limits

| What | Allowed |
| --- | --- |
| A request's body | 64 KB |
| An ID | 100 characters: letters, numbers, `.` `_` `:` `-` |
| Name of a person, printer, connection or project, and of a part in a print file | 80 characters |
| Username | 3 to 30 characters: letters, numbers, `.` `_` `-` |
| Email | 254 characters |
| Brand, vendor, storage location, country, name of a tag's standard | 80 characters |
| Material name | 120 characters |
| Batch, serial, GTIN, material ID and the other codes | 64 characters |
| Material type | 1 to 16 capital letters or numbers, such as `PA612` |
| Tags, certifications | 32 and 16; each up to 64 small letters, numbers or `_` |
| Color | `#` and six hex digits |
| Full weight | above 0, up to 25,000 g |
| Weight left | 0 up to the full weight |
| Empty spool | 0 to 5,000 g |
| Diameter | above 0, up to 5 mm |
| Length | 0 to 15,000,000 mm (15 km) |
| Density | above 0, up to 20 g/cm³ |
| Nozzle and preheat temperature | -50 to 500 °C; the minimum can't be above the maximum |
| Bed, chamber and drying temperature | -50 to 250 °C |
| Drying time | 0 to 10,080 minutes (7 days) |
| Max volumetric flow | 0 to 200 mm³/s |
| Part cooling fan | 0 to 100% |
| Price | 0 to 10,000,000 cents, whole |
| Currency | a code that exists, such as `USD` |
| Files in a project | 50 |
| Name of a print file | 200 characters |
| Filaments in a print file | 32, each with up to 20 parts |
| Sliced files of one file | 16 |
| Copies of a file | 1 to 99 |
| Picture of a file | 24,000 characters, as a data URL |
| Spools for one filament of a project | 10 |
| Model stored for the 3D view | 200 MB (209,715,200 bytes) each, and 5 GB for a workspace |
| Dates and times | ISO 8601 with a time zone, from 2000 to a year from now |

They are in one place in the code, [`limits.ts`](../layers/common/src/shared/input-validation/limits.ts), and the website's forms have the same.

## Authorization model

Every `/workspaces/{workspaceId}/...` route is checked once, centrally, before any of that request's actual logic runs. The caller must be a member of `{workspaceId}`, with a role or permission that allows the route. Anything else is a `403`, which doesn't say why. `workspaceId` is an explicit path parameter, not derived from the token, so this check is what keeps one user out of another's workspace.

A member has one of three roles. `owner` and `admin` may do everything with filament; a `member` only what their four filament permissions (`create`, `read`, `update`, `delete`) allow, all off when they join.

| Route | Who may call it |
| --- | --- |
| `GET /workspaces/{workspaceId}` | any member |
| `PATCH /workspaces/{workspaceId}` | owner, admin |
| `GET .../spools`, `GET .../spools/{spoolId}`, `GET .../spools/{spoolId}/usage` | owner, admin, or filament `read` |
| `POST .../spools` | owner, admin, or filament `create` |
| `PATCH .../spools/{spoolId}` | owner, admin, or filament `update` |
| `DELETE .../spools/{spoolId}` | owner, admin, or filament `delete` |
| `GET .../printers` | owner, admin, filament `read`, or a connection |
| `GET .../printers/{printerId}/slots/{slot}` | owner, admin, or filament `read` |
| `PUT`, `DELETE .../printers/{printerId}/slots/{slot}` | owner, admin, filament `update`, or a connection |
| `GET .../prints/needs-spool` | owner, admin, or filament `read` |
| `POST .../prints` | owner, admin, filament `update`, or a connection |
| `PUT .../prints/{printId}/slots/{slot}/spool` | owner, admin, or filament `update` |
| `POST .../printers`, `PATCH`, `DELETE .../printers/{printerId}` | owner, admin |
| `GET .../projects`, `GET .../projects/{projectId}`, `GET .../files/{fileId}/model` | owner, admin, or filament `read` |
| Every other route under `.../projects` | owner, admin, or filament `update` |
| `GET`, `POST .../connections`, `PATCH`, `DELETE .../connections/{connectionId}` | owner, admin |
| `PUT .../connections/{connectionId}/printers` | that connection only |
| `GET .../members` | any member |
| `POST .../members`, `PATCH .../members/{userId}/permissions` | owner, admin |
| `PATCH .../members/{userId}/role` | owner |
| `DELETE .../members/{userId}` | owner, admin; an admin only for a `member`, and nobody for the owner |

The rules live in `handlers/permission-authorizer/util/routeRequirements.ts`.

`/me` and `/user/setup` have no `workspaceId`: they operate on the caller's own identity (the JWT's `sub`), nothing else.

## Endpoints

### `GET /health`

No auth. Returns `200 { "status": "ok" }`. Used as a deploy/CORS smoke test.

### `GET /me`

Get the signed-in user's profile plus every workspace they belong to.

- **200** → `{ "user": {...}, "workspaceIds": ["..."] }`
- **404** → not an error condition — means the Cognito account exists but hasn't called `POST /user/setup` yet. This is exactly the signal the frontend uses to route a first-time signer-in to the setup form (`RequireProfile`'s guard logic treats it as `null`, not a query error).

### `PATCH /me`

Update the signed-in user's `preferences`. Partial — send only the keys you want to change. This is the only field `/me` supports updating; there's no way to change `name`/`username`/`email` via this API (Profile is read-only in the frontend, and nothing on the backend contradicts that).

Request body:

```json
{ "preferences": { "weightUnit": "kg", "theme": "light" } }
```

Each present preference key is validated against its fixed set of allowed values: `weightUnit` (`g`/`kg`), `temperatureUnit` (`C`/`F`), `lengthUnit` (`m`/`ft`), `theme` (`dark`/`light`), `defaultEntryMode` (`nfc`/`manual`). `currency` is a currency code that exists, such as `USD`. `materialOrder` is a list of up to 100 distinct material types (`["PETG", "PLA"]`), replaced whole on each update; an empty list means the inventory page orders its sections automatically. A key that isn't one of these is a `400`.

- **200** → `{ "user": {...} }` (the full, merged profile)
- **400** → `preferences` is missing, or a key in it is unknown or has a value it can't hold
- **404** → not an error condition in the schema sense, but shouldn't normally happen for a signed-in caller — means the profile row was deleted (e.g. mid-request account deletion) between token issuance and this request

### `DELETE /me`

Permanently delete the signed-in user's account and everything tied to it. Identity is always derived from the JWT's `sub` claim — never a path parameter or request body field — so this endpoint can only ever delete the caller's own account.

This is a **hard delete**: the Cognito user is removed too (`AdminDeleteUserCommand`), not just the DynamoDB profile — the account can no longer sign in afterward, not merely lose its data.

Cascade behavior per workspace the user belongs to:

- **Sole member** → the entire workspace is deleted: metadata, spools, every spool's usage events, and what its members were notified of.
- **Member, not owner** → only the user's own membership row is removed; the workspace and its data are untouched.
- **Owner, with other members** → the caller decides, in the request body: hand the workspace to another member, or delete it for everyone.

`GET /me/deletion-impact` lists the workspaces that need that decision. When there are none, no body is needed. Otherwise send one entry for each:

```json
{
  "workspaceResolutions": {
    "<workspaceId>": { "action": "reassign", "newOwnerId": "<userId>" },
    "<another workspaceId>": { "action": "delete" }
  }
}
```

Deletion runs as a sequence of batched, idempotent deletes rather than one transaction (spool/usage-event counts are unbounded and DynamoDB transactions cap at 100 items) — safely re-invokable if it's interrupted partway through (e.g. a Lambda timeout). The Cognito user is only removed after all DynamoDB cleanup succeeds; if that last step fails, it's logged but still reported as success, since the account's data is irrecoverably gone either way at that point.

- **204** → deleted, no body
- **400** → `RESOLUTION_REQUIRED` when a workspace is missing its decision (`error.workspaceIds` lists which), or `VALIDATION_ERROR` when a decision is neither of the two above, or a `newOwnerId` isn't another member of that workspace. Nothing has been deleted.
- **404** → the profile was already gone (e.g. a retried request after a successful prior delete)
- **500** → unexpected failure during DynamoDB cleanup (Cognito user is untouched in this case — safe to retry)

### `GET /me/deletion-impact`

List the workspaces the caller owns that have other members, which `DELETE /me` needs a decision for. Each comes with those members, to choose a new owner from.

- **200** → `{ "workspaces": [{ "workspaceId": "...", "name": "...", "members": [{ "userId": "...", "name": "...", "role": "member" }] }] }` (an empty array if there are none)

### `GET /me/notifications`

The caller's notifications, newest first, at most 100. `?workspaceId=...` gives only those about that workspace. They are removed after 90 days, or when the caller leaves the workspace.

- **200** → `{ "notifications": [...], "unreadCount": 1 }`

```json
{
  "id": "2026-12-28T12:31:04.512Z-6f0c2b7de1a94c38", "kind": "check_print", "workspaceId": "...", "createdAt": "2026-12-28T12:31:04.512Z",
  "printId": "mk39-1766923331", "printName": "Benchy.gcode", "printerName": "MK3.9",
  "spoolId": "c41a...", "spoolName": "Galaxy Black", "reasons": ["other_material"], "read": false, "done": false
}
```

| `kind` | When | Who gets it | Its own fields |
| --- | --- | --- | --- |
| `needs_spool` | A print is recorded and part of it has no spool | Members who can update filament | `printId`, `printName`, `printerName` |
| `low_stock` | A print, or choosing a spool for one, takes a spool below the workspace's `lowStockThresholdG` | Members who can read filament | `spoolId`, `spoolName`, `remainingWeightG` |
| `check_print` | A new print has the flag `spool_changed`, `other_material` or `restarted` | Members who can update filament | Those of both; `reasons` lists the flags, and the spool is the first one that has one |

Names and weights are as they were at the time. `done` means it needs nobody any more: for `needs_spool`, once all of the print has a spool. What is done counts as read.

### `PATCH /me/notifications`

Mark some of the caller's own notifications as read, up to 100 at a time. An ID that isn't in the caller's list is skipped.

```json
{ "readIds": ["2026-12-28T12:31:04.512Z-6f0c2b7de1a94c38"] }
```

- **204** → done, no body
- **400** → `readIds` is missing, empty or too long

### `GET /me/notification-settings`

Which kinds of notification the caller gets. All are on until they are turned off.

- **200** → `{ "settings": { "needs_spool": true, "low_stock": true, "check_print": true } }`

### `PATCH /me/notification-settings`

Turn kinds on or off for the caller; send only those that change. It counts for notifications from then on.

```json
{ "low_stock": false }
```

- **200** → `{ "settings": {...} }`, all of them
- **400** → a kind that doesn't exist, or a value other than `true` or `false`

### `POST /user/setup`

Complete first-time profile setup: creates the user's profile, a personal workspace (owned by them), and the owner membership record, all in one DynamoDB transaction. **Idempotent** — calling it again for an already-provisioned user just returns their existing data with `200`, doesn't error or create a second workspace.

Request body:

```json
{ "name": "Jonathan Mabrito", "username": "jmabrito" }
```

- **200** → already provisioned, existing data returned unchanged, whatever name was sent
- **201** → newly provisioned
- **400** → `name` or `username` doesn't fit the [limits](#limits), also for someone who already has a profile. Usernames from before these rules keep working
- **409** → username already taken (case-insensitive — `JMabrito` collides with `jmabrito`)

### `GET /workspaces/{workspaceId}`

Get workspace metadata and settings.

- **200** → `{ "workspace": {...} }`. `lowStockThresholdG` (default `200`), `defaultDiameterMm` (default `1.75`), and `defaultEmptySpoolWeightG` (default `215`) are defensively backfilled on every read if missing from storage — the response always has all three, even for workspaces provisioned before these fields existed. This is read-time only; nothing is written back. Also has the caller's own `callerRole` and, for a `member`, their `callerFilamentPermissions`, so the frontend knows what to offer.
- **403** → see [Authorization model](#authorization-model)
- **404** → no such workspace

### `PATCH /workspaces/{workspaceId}`

Update workspace settings. Partial — send only the fields you want to change.

Request body (all optional, at least one expected):

```json
{ "lowStockThresholdG": 150, "defaultDiameterMm": 1.75, "defaultEmptySpoolWeightG": 200, "defaultPrinterId": "printer-1" }
```

`lowStockThresholdG` is 0 to 25,000, and the default diameter and empty spool have the same [limits](#limits) as a spool's. `defaultPrinterId` is an ID.

- **200** → `{ "workspace": {...} }` (the full, merged workspace, in the same shape as `GET`)
- **400** → a field is unknown or has a value it can't hold
- **403** → see [Authorization model](#authorization-model)
- **404** → no such workspace

### `GET /workspaces/{workspaceId}/spools`

List every spool in the workspace.

- **200** → `{ "spools": [...] }` (empty array, not a 404, if the workspace has none yet)
- **403** → see [Authorization model](#authorization-model)

### `POST /workspaces/{workspaceId}/spools`

Add a spool. Required fields: `brand`, `materialType`, `materialName`, `status`, `netWeightG`, `remainingWeightG`, `filamentDiameterMm` and `tags` (a list, which may be empty). See [Limits](#limits) for what each can hold. `status` is one of `in_use`, `stored`, `empty` or `archived`. Every other `Spool` field (see [`openapi.yaml`](../openapi.yaml) for the full ~40-field list — print temperatures, drying profile, OpenPrintTag identifiers, NFC tag status, purchase info, etc.) is optional.

`id`, `workspaceId`, `addedBy`, `createdAt`, `updatedAt`, `weighedAt`, `loadedInPrinterId` and `loadedInSlot` are **always set by the server**. Sending one of them is a `400`, like any other field that isn't part of a spool.

The starting weight opens the spool's history (see `GET .../usage`). If only that second write fails, the spool is still created and the miss is logged.

- **201** → `{ "spool": {...} }` (the full created spool, including server-assigned `id`/`createdAt`/`updatedAt`)
- **400** → a required field is missing, or a field is unknown or has a value it can't hold
- **403** → see [Authorization model](#authorization-model)

### `GET /workspaces/{workspaceId}/spools/{spoolId}`

Get one spool.

- **200** → `{ "spool": {...} }`
- **403** → see [Authorization model](#authorization-model)
- **404** → no spool with this ID *in this specific workspace* (a real spool ID from a different workspace also 404s, not 403 — the workspace-membership check already ran and passed by this point; the spool genuinely isn't found under this `workspaceId`'s partition)

### `PATCH /workspaces/{workspaceId}/spools/{spoolId}`

Update a spool. Partial — send only the fields you want to change.

Every `Spool` field is updatable **except**: `id`, `workspaceId`, `addedBy`, `createdAt`, `updatedAt`, `weighedAt` (server-controlled), `loadedInPrinterId` and `loadedInSlot` (set by loading and unloading a printer's slot), and the nested `tag` object (NFC tag hardware state, only set when the spool is created). Sending one of those, or a field that isn't part of a spool, is a `400`.

Each field that is sent is checked as on create. Fields that aren't sent aren't checked, so a spool saved before a limit existed can still be changed and put right.

Two rules compare two fields: `remainingWeightG` can't be more than `netWeightG`, nor `minNozzleTempC` more than `maxNozzleTempC`. A request with only one of the two is compared with the other as it is saved, in the same write, so two people who change one each can't break the rule together.

Send `null` to clear an optional field. Required ones (`brand`, `materialType`, `materialName`, `status`, `tags`, `netWeightG`, `remainingWeightG`, `filamentDiameterMm`) can change but not be cleared, so `null` there is a `400`.

`expectedRemainingWeightG` is optional and isn't stored: what the caller believes the spool weighs now. If a print was recorded meanwhile, nothing changes and the answer is a `409`.

Setting `remainingWeightG` counts as weighing the spool and sets `weighedAt`. A print that ended before then is added to its history but no longer subtracted.

When `remainingWeightG` changes, the new weight is also added to the spool's history (see `GET .../usage`). If only that second write fails, the update still succeeds and the miss is logged.

- **200** → `{ "spool": {...} }` (the full, merged spool)
- **400** → a field is unknown, or has a value it can't hold
- **403** → see [Authorization model](#authorization-model)
- **404** → no spool with this ID in this workspace
- **409** `WEIGHT_CHANGED` → the spool no longer weighs `expectedRemainingWeightG`

### `DELETE /workspaces/{workspaceId}/spools/{spoolId}`

Delete a spool and its usage history. Immediate and permanent, with no undo. A spool that is in a printer is unloaded first.

- **204** → deleted, no body
- **403** → see [Authorization model](#authorization-model)
- **404** → no spool with this ID in this workspace
- **409** `SLOT_CHANGED` → the spool was loaded into a printer at the same moment; try again

### `GET /workspaces/{workspaceId}/spools/{spoolId}/usage`

List a spool's usage history, oldest first: one event when it was added, one per print that used it, and one per weight set by hand. The API writes these itself; spools from before that existed start with their next change.

- **200** → `{ "usageEvents": [...] }` (empty array, not a 404, if the spool has no logged usage yet)
- **403** → see [Authorization model](#authorization-model)
- **404** → no spool with this ID in this workspace

An event with a `printId` came from a print and also has `printJobName`, `outcome`, `slot`, `printerId`, `printerName`, `slotWord` (unless the printer has one slot), `durationMin` when the start is known, and `flags` when there is something to check (see `POST .../prints`), with `reportedMaterial` for `other_material`. `connectionName` says which connection reported it. Its `occurredAt` is when the print ended.

`remainingWeightG` and `usedWeightG` are worked out from the whole history on every read, so a print that is reported late, or moved to another spool, corrects the events after it.

**Why this endpoint checks the spool's workspace membership explicitly, not just the caller's:** usage events are stored keyed by spool ID alone, not nested under a workspace the way spools themselves are. Without an explicit "does this spool actually belong to `{workspaceId}`" check before querying, a member of workspace A could read workspace B's usage history just by guessing or observing a spool ID that belongs to B. This endpoint always does that check first — a spool that doesn't belong to the given workspace 404s before any usage data is ever queried.

### `GET /workspaces/{workspaceId}/printers`

List the workspace's printers, oldest first, each with what is loaded in it.

- **200** → `{ "printers": [...] }`:

```json
{
  "id": "8f1c...", "workspaceId": "5b7e...", "name": "MK3.9", "slotCount": 5, "slotWord": "slot",
  "slots": [{ "slot": 2, "spoolId": "c41a...", "loadedAt": "2026-12-28T10:00:00.000Z", "loadedBy": "..." }],
  "createdAt": "...", "updatedAt": "..."
}
```

`slots` has only the slots with a spool in them. Slots are numbered from 1.

- **403** → see [Authorization model](#authorization-model)

### `POST /workspaces/{workspaceId}/printers`

Add a printer. All three fields are required, and any other is a `400`:

| Field | Rule |
| --- | --- |
| `name` | text, 1 to 80 characters without the outer spaces |
| `slotCount` | whole number, 1 to 20: how many spools it holds at once |
| `slotWord` | `slot` or `tool`: what this printer calls them |

- **201** → `{ "printer": {...} }`
- **400** → `error.fields` lists every wrong field
- **403** → see [Authorization model](#authorization-model)

### `PATCH /workspaces/{workspaceId}/printers/{printerId}`

Update a printer. Partial: send only the fields you want to change, with the same rules as above.

- **200** → `{ "printer": {...} }`
- **400** → `error.fields` lists every wrong field
- **403** → see [Authorization model](#authorization-model)
- **404** → no printer with this ID in this workspace
- **409** `SLOTS_IN_USE` → a lower `slotCount` would remove a slot that has a spool in it; `error.message` says which to unload. `SLOT_CHANGED` → a slot was changed at the same moment; try again

### `DELETE /workspaces/{workspaceId}/printers/{printerId}`

Remove a printer, for good: adding it again makes a new one. Its spools are unloaded, as below, and keep their weight and history.

- **204** → removed, no body
- **403** → see [Authorization model](#authorization-model)
- **404** → no printer with this ID in this workspace
- **409** `SLOT_CHANGED` → a slot was changed at the same moment; try again

### `GET /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}`

What is in a slot, and what was in it before.

- **200** → `{ "slot": { "loaded": {...} | null, "recentSpoolIds": ["..."] } }`. `recentSpoolIds` has up to 10 earlier spools, most recent first. Some may have been deleted since.
- **400** → `slot` isn't a whole number from 1 to 20
- **403** → see [Authorization model](#authorization-model)
- **404** → no such printer, or it doesn't have this slot

### `PUT /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}`

Load a spool into a slot.

```json
{ "spoolId": "c41a...", "expectedSpoolId": null }
```

The spool becomes `in_use`, leaves the slot it was in, if any, and the spool that was in this slot is unloaded. All of it happens or none of it. Loading the spool that is already there changes nothing.

`expectedSpoolId` is optional: what the caller believes is in the slot, `null` for nothing. If it's something else by now, nothing changes and the answer is a `409`.

**By tag:** `{ "tagInstanceUuid": "..." }` instead loads the one spool with that `instanceUuid`. If none has it, or several do, the slot is emptied (`"loaded": null`), so its next print asks for a spool. Sending the same tag again never takes out a spool someone put there since.

- **200** → `{ "loaded": { "slot": 2, "spoolId": "c41a...", "loadedAt": "...", "loadedBy": "..." } }`
- **400** → a bad slot number, or `error.fields` lists every wrong field
- **403** → see [Authorization model](#authorization-model)
- **404** → no such printer or spool, or the printer doesn't have this slot
- **409** `SLOT_CHANGED` → the slot holds something else, or was changed at the same moment

### `DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}`

Unload a slot. The spool becomes `stored`, or `empty` with nothing left, and keeps its `storageLocation`. A status someone gave it while it was loaded (such as `archived`) stays. A slot that is already empty is fine.

`?expectedSpoolId=...` is optional: unload only if the slot still holds that spool.

- **204** → unloaded, no body
- **400**, **403**, **404**, **409** → as for `PUT`

### `POST /workspaces/{workspaceId}/prints`

Record what a print used, and take it off its spools.

```json
{
  "printId": "mk39-1766923331", "printerId": "8f1c...", "name": "Benchy.gcode", "outcome": "finished",
  "startedAt": "2026-12-28T10:00:00Z", "endedAt": "2026-12-28T12:30:00Z",
  "used": [{ "slot": 2, "grams": 42 }, { "slot": 3, "lengthMm": 1200, "materialType": "PETG" }]
}
```

- `printId` is the caller's own ID for the print. Sending the same one again changes nothing and answers with the print as it is, so it's always safe to retry.
- `outcome` is `finished`, `failed`, `cancelled` or `unknown`. `used` is what was really used, also for a print that didn't finish.
- Each slot has `grams` or `lengthMm`, not both. A length is weighed with the spool's own diameter and density, or the usual density of its material. Slots that used nothing are ignored.
- Optional: `startedAt`; `restarted: true` when the printer restarted and may have lost count; and per slot `materialType` (what the printer says is in it), `spoolId` and `tagInstanceUuid`.

**Which spool:** `spoolId` if given; else the one spool whose `instanceUuid` is `tagInstanceUuid`; else the spool that was in the slot when the print started, or the first one loaded before it ended if the slot was empty. Without any of these, or if that spool was deleted, the slot waits in `GET .../prints/needs-spool`.

- **201** → recorded. **200** → it already was. Both: `{ "print": {...} }`. A connection's print from a printer that was left out is a **200** with `"print": null`

```json
{
  "id": "mk39-1766923331", "workspaceId": "...", "printerId": "8f1c...", "printerName": "MK3.9", "slotWord": "slot",
  "name": "Benchy.gcode", "outcome": "finished", "startedAt": "...", "endedAt": "...", "recordedBy": "...", "recordedAt": "...",
  "parts": [{ "slot": 2, "charges": [{ "spoolId": "c41a...", "usedWeightG": 42, "subtractedWeightG": 42, "flags": [] }] }]
}
```

`connectionName` is there when a connection reported it, whose ID is then in `recordedBy` as `connection:...`. A charge without a spool yet has `spoolId: null`. `flags` say what to know or check:

| Flag | Meaning |
| --- | --- |
| `already_weighed` | The spool was weighed after the print ended, so nothing was subtracted |
| `weighed_during_print` | It was weighed while the print ran, so part of the print may count twice |
| `spool_changed` | The slot had another spool too during the print; the first one was charged |
| `other_material` | The printer reported another material than the spool's |
| `ran_out` | The print used more than the spool had left; it now has 0 g |
| `restarted` | The printer restarted, so some of what it used may be missing |

- **400** → a field is missing, unknown or has a value it can't hold; `error.fields` lists them all
- **403** → see [Authorization model](#authorization-model)
- **404** → no such printer, or no spool with a given `spoolId`

### `GET /workspaces/{workspaceId}/prints/needs-spool`

List the parts of prints that nobody knows the spool of, latest first.

- **200** → `{ "waiting": [{ "printId", "slot", "printerId", "printerName", "slotWord", "name", "outcome", "usedWeightG", "materialType", "endedAt" }] }`. `slotWord` and `materialType` may be absent. For a length, `usedWeightG` is an estimate until the spool is known.
- **403** → see [Authorization model](#authorization-model)

### `PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool`

Say which spool a slot's filament came from.

```json
{ "spoolId": "c41a...", "fromSpoolId": "9d02...", "keepWeightG": 30 }
```

Without `fromSpoolId` it's for a slot that needs a spool. With it, the filament moves from that spool: it gets its grams back and the other one loses them, or neither happens. A spool that was weighed since the print keeps its weight. `keepWeightG` leaves that many grams where they were, for a spool that was changed halfway. Asking twice changes nothing the second time.

- **200** → `{ "print": {...} }`, as for `POST .../prints`
- **400** → a field is missing, unknown or has a value it can't hold, or both spools are the same
- **403** → see [Authorization model](#authorization-model)
- **404** → no such print, slot in it, or spool
- **409** `PRINT_CHANGED` → someone else chose or moved it first

### `GET /workspaces/{workspaceId}/projects`

List the workspace's projects, changed last first, each with its files. The files come without their pictures, to keep the answer small.

- **200** → `{ "projects": [...] }`
- **403** → see [Authorization model](#authorization-model)

### `POST /workspaces/{workspaceId}/projects`

Add a project. The body is `{ "name": "Desk lamp" }`.

- **201** → `{ "project": {...} }`
- **400** → `error.fields` lists every wrong field
- **403** → see [Authorization model](#authorization-model)

### `GET /workspaces/{workspaceId}/projects/{projectId}`

One project, with its files in the order they were added.

- **200** → `{ "project": {...} }`:

```json
{
  "id": "3d0f...", "workspaceId": "5b7e...", "name": "Desk lamp", "picture": "data:image/webp;base64,...",
  "choices": [{ "colorHex": "#26272f", "materialType": "PLA", "spoolIds": ["c41a..."] }],
  "files": [{
    "id": "91be...", "projectId": "3d0f...", "name": "lamp.3mf", "kind": "model", "bedCount": 2,
    "filaments": [
      { "index": 1, "colorHex": "#26272f", "materialType": "PLA", "parts": ["Base", "Arm"], "onBeds": [1, 2] },
      { "index": 2, "colorHex": "#e8621d", "materialType": "PETG", "parts": ["Shade"], "onBeds": [2] }
    ],
    "beds": [{ "name": "lamp-bed1.bgcode", "number": 1, "grams": [{ "index": 1, "grams": 130.4 }], "printed": 1 }],
    "copies": 2, "printed": 0, "picture": "data:image/webp;base64,...", "addedAt": "...", "addedBy": "..."
  }],
  "createdAt": "...", "createdBy": "...", "updatedAt": "..."
}
```

- `filaments` is what the file needs. `index` is the filament's place in the slicer. `colorHex` and `materialType` are left out when the file doesn't say. `isStarterColor` is `true` for a color the slicer filled in, as long as nobody has said it's the one they want. `onBeds` are the beds it's used on, from 1; it's left out when there is one bed, or when it isn't known.
- `beds` are the sliced files that belong to it. They say how many grams one print uses, so a file without them has no grams. `number` is which bed it is, from 1, and no two can have the same one; it's left out when there is one bed, or when it isn't known. `bedCount` is how many beds there are, sliced or not.
- `copies` is how often the file is printed. With several beds it can also have `bedCopies`, such as `[2, 1]`: how often each bed is printed, in their order. `copies` is then only for a sliced file that isn't known to be a certain bed. Each bed has its own `printed`; the file's `printed` is for the beds that aren't in `beds`, so for all of a file that isn't sliced.
- `modelBytes` is how large the stored model is. It's left out when there is none, and then there is nothing to show in 3D.
- `choices` are the spools chosen for each filament. A filament is its color and material: files that need the same one share its spools. One with `isStarterColor` is kept apart from the same color chosen by a person. A spool that was deleted is left out.
- **403** → see [Authorization model](#authorization-model)
- **404** → no project with this ID in this workspace

### `PATCH /workspaces/{workspaceId}/projects/{projectId}`

Rename a project. The body is `{ "name": "Desk lamp" }`.

- **204** → renamed, no body
- **400** → `error.fields` lists every wrong field
- **403** → see [Authorization model](#authorization-model)
- **404** → no project with this ID in this workspace
- **409** `PROJECT_CHANGED` → others kept changing the project at the same moment; try again. Every change to a project can answer this

### `DELETE /workspaces/{workspaceId}/projects/{projectId}`

Delete a project and its files. Immediate and permanent. Its spools stay as they are.

- **204** → deleted, no body
- **403** → see [Authorization model](#authorization-model)
- **404** → no project with this ID in this workspace

### `POST /workspaces/{workspaceId}/projects/{projectId}/files`

Add what was read from a print file. The browser reads it, and the file itself never goes through the API. A 3MF can be [stored for the 3D view](#post-workspacesworkspaceidprojectsprojectidfilesfileidmodel) afterwards.

`name`, `kind` (`model`, or `sliced` for a file that was added sliced), `bedCount`, `filaments` and `beds` are required, as shown above; `beds` can be empty. `picture` is a small WebP, JPEG or PNG as a data URL. `copies` is 1 and `printed` 0 when left out. `bedCopies` can be left out too. `replaces` lists the IDs of files this one takes the place of, in the same step: the version from before, or sliced files that turn out to belong to it.

- **201** → `{ "file": {...} }`
- **400** → `error.fields` lists every wrong field, such as a bed with grams for an `index` that isn't in `filaments`, or an `onBeds` above `bedCount`
- **403** → see [Authorization model](#authorization-model)
- **404** → no project with this ID in this workspace
- **409** `PROJECT_FULL` → the project has 50 files

### `PATCH /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}`

Change `copies`, `bedCopies`, `printed`, `beds` or `filamentBeds`. Partial: send only the fields you want to change. `beds` is the whole list, and `bedCopies` has one number for each of the file's beds. More printed than there are copies counts as all of them. `filamentBeds` has the `onBeds` of every filament, in the order of `filaments`, such as `[[1, 2], [2]]`: for a file that was added before they were read.

- **200** → `{ "file": {...} }`
- **400** → `error.fields` lists every wrong field
- **403** → see [Authorization model](#authorization-model)
- **404** → no such project, or it doesn't have this file

### `DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}`

Remove a file from a project. Spools chosen for a filament that no other file needs go with it.

- **204** → removed, no body
- **403** → see [Authorization model](#authorization-model)
- **404** → no such project, or it doesn't have this file

### `POST /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model`

Ask to store the 3MF of a file, so it can be shown in 3D. The body is `{ "bytes": 57983110 }`, exactly how large it is.

- **200** → `{ "upload": { "url": "https://...", "fields": { "key": "...", "Policy": "...", ... } } }`. Send a form (`multipart/form-data`) to `url` with all the `fields` and then the file, as `file`, within 15 minutes. S3 refuses one of another size. Then say it's done with the `PUT` below: until then nothing is stored, and after a day the upload is gone
- **400** → `error.fields` lists every wrong field, such as a file that is too large
- **403** → see [Authorization model](#authorization-model)
- **404** → no such project, or it doesn't have this file
- **409** `STORAGE_FULL` → the workspace has no room for it
- **409** `MODEL_STORED` → its model is stored already

### `PUT /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model`

Say that the upload is done. No body. Safe to send again.

- **200** → `{ "file": {...} }`, with its `modelBytes`
- **403** → see [Authorization model](#authorization-model)
- **404** → no such project, or it doesn't have this file
- **409** `MODEL_NOT_UPLOADED` → there is no finished upload
- **409** `STORAGE_FULL` → others filled the workspace meanwhile. The upload is deleted

### `GET /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model`

A link to download the stored 3MF.

- **200** → `{ "url": "https://..." }`. It works for 5 minutes, without a sign-in: don't keep or share it
- **403** → see [Authorization model](#authorization-model)
- **404** → no such file, or its model isn't stored

A stored model is deleted with its file, its project or its workspace.

### `PUT /workspaces/{workspaceId}/projects/{projectId}/filament`

Choose the spools for one of the project's filaments, or correct it. `colorHex` and `materialType` say which one, as it is in the project now; `null` is for what the file doesn't say. Add `"isStarterColor": true` when the filament has it. Send one of:

```json
{ "colorHex": "#26272f", "materialType": "PLA", "spoolIds": ["c41a...", "77d0..."] }
{ "colorHex": "#26272f", "materialType": "PLA", "correction": { "colorHex": "#1b1b1b", "materialType": "PETG" } }
```

`spoolIds` is the whole list; empty takes them all off. Nothing changes on the spools themselves. A `correction` changes the filament in every file, and it keeps its spools. It also ends `isStarterColor`, so send the same color to say that it's right. If the project has the corrected filament already, the two become one with the spools of both, up to 10.

- **204** → changed, no body
- **400** → `error.fields` lists every wrong field
- **403** → see [Authorization model](#authorization-model)
- **404** → no such project, or no spool with one of the `spoolIds`
- **409** `FILAMENT_CHANGED` → no file in the project has this filament any more: it was corrected or removed at the same moment

### `GET /workspaces/{workspaceId}/connections`

List the workspace's connections, oldest first. Never their keys.

- **200** →

```json
{
  "connections": [{
    "id": "3f1c...", "workspaceId": "...", "name": "Prusa Connect", "createdBy": "...", "createdAt": "...", "lastUsedAt": "...",
    "printers": [
      { "id": "a81f...", "name": "MK3.9", "slotCount": 5, "slotWord": "slot", "status": "matched", "printerId": "8f1c..." },
      { "id": "b02c...", "name": "CORE One", "slotCount": 1, "slotWord": "slot", "status": "waiting" }
    ]
  }]
}
```

`printers` are the ones it reported last. `id` is the connection's own ID, `printerId` the Filacrypt printer it is matched to.

- **403** → see [Authorization model](#authorization-model)

### `POST /workspaces/{workspaceId}/connections`

Add a connection.

```json
{ "name": "Prusa Connect" }
```

- **201** → `{ "connection": {...}, "key": "filacrypt_..." }`. This is the only time the key is shown: only a hash of it is stored.
- **400** → `error.fields` lists every wrong field
- **403** → see [Authorization model](#authorization-model)

### `PATCH /workspaces/{workspaceId}/connections/{connectionId}`

Rename a connection, or say which printers its printers are. `null` leaves one out. Printers that aren't mentioned stay as they are.

```json
{ "printers": [{ "id": "b02c...", "printerId": "77d0..." }, { "id": "c9e1...", "printerId": null }] }
```

Leaving a printer out also clears its prints from before it was matched that still need a spool.

- **200** → `{ "connection": {...} }`
- **400** → `error.fields` lists every wrong field, or two of its printers are matched to the same one
- **403** → see [Authorization model](#authorization-model)
- **404** → no such connection or printer, or the connection never reported a printer with this `id`

### `DELETE /workspaces/{workspaceId}/connections/{connectionId}`

Disconnect. The key stops working on the next request. Prints it reported stay.

- **204** → disconnected, no body
- **403** → see [Authorization model](#authorization-model)
- **404** → no such connection

### `PUT /workspaces/{workspaceId}/connections/{connectionId}/printers`

Say which printers a connection sees now. Only that connection may, with its key. The list replaces the one from before; matches are kept, also for a printer that is left out of one report.

```json
{ "printers": [{ "id": "a81f...", "name": "MK3.9", "slotCount": 5, "slotWord": "slot" }] }
```

- **200** → `{ "printers": [...] }`, each with its `status`, as in `GET .../connections`
- **400** → `error.fields` lists every wrong field; at most 50 printers
- **403** → see [Authorization model](#authorization-model)

### `GET /workspaces/{workspaceId}/members`

List everyone in the workspace, in no particular order.

- **200** → `{ "members": [{ "userId": "...", "name": "...", "email": "...", "role": "member", "filamentPermissions": {...}, "joinedAt": "..." }] }`. The owner has no `filamentPermissions`.
- **403** → see [Authorization model](#authorization-model)

### `POST /workspaces/{workspaceId}/members`

Add an existing Filacrypt user, by email. It takes effect right away and nothing is emailed. They start as a `member` with every filament permission off.

Request body:

```json
{ "email": "someone@example.com" }
```

- **201** → `{ "member": {...} }`
- **400** → `email` is missing or isn't an email address
- **403** → see [Authorization model](#authorization-model)
- **404** → no Filacrypt user has that email
- **409** → `ALREADY_MEMBER`

### `DELETE /workspaces/{workspaceId}/members/{userId}`

Remove someone from the workspace. They lose access immediately; the spools they added stay.

- **204** → removed, no body
- **403** → see [Authorization model](#authorization-model). Also when the target is the owner, or an admin and the caller isn't the owner.
- **404** → they aren't a member

### `PATCH /workspaces/{workspaceId}/members/{userId}/role`

Make a member an admin, or an admin a member. Ownership only moves when the owner deletes their account.

Request body, `admin` or `member`:

```json
{ "role": "admin" }
```

- **200** → `{ "member": {...} }`
- **400** → any other role, or the target is the owner
- **403** → see [Authorization model](#authorization-model)
- **404** → they aren't a member

### `PATCH /workspaces/{workspaceId}/members/{userId}/permissions`

Change what a member may do with filament. Partial: permissions left out stay as they are. They only matter for the role `member`.

Request body:

```json
{ "filamentPermissions": { "read": true, "update": true } }
```

- **200** → `{ "member": {...} }`
- **400** → a permission is unknown or not a boolean, or the target is the owner, who always has full access
- **403** → see [Authorization model](#authorization-model)
- **404** → they aren't a member

### `POST /chat`

Ask the assistant. Not on the API's base URL: it is a streaming Lambda of its own, at `https://filacrypt.com/chat`, and takes the same bearer token. Needs filament `read` in `workspaceId`, the workspace that is open. The assistant looks up spools, printers, prints and projects there, and in the caller's other workspaces when the question is about those and they have `read` there too. It can't change anything.

Request body, the conversation so far with the new question last: at most 20 messages, each question up to 2,000 characters and each answer up to 20,000. `role` is `user` or `assistant`, and `content` is text.

```json
{
  "workspaceId": "...",
  "messages": [{ "role": "user", "content": "What did I print with this spool this week?" }],
  "timeZone": "America/New_York",
  "viewing": { "kind": "spool", "id": "..." }
}
```

- `timeZone` (optional, UTC when left out): an IANA name, for what "today" and "this week" mean
- `viewing` (optional): the page that is open, for what "this spool" or "this project" means. `kind` is `spool` or `project`.

The answer is always a `200` with one JSON object per line (`application/x-ndjson`), sent as it is written:

- `{ "type": "step", "lookingAt": "prints" }`: what it is looking up now: `workspaces`, `spools`, `history` (of a spool), `printers`, `prints` or `projects`
- `{ "type": "text", "delta": "..." }`: the next piece of the answer
- `{ "type": "spools", "ids": ["..."] }` and `{ "type": "projects", "ids": ["..."] }`: spools and projects to show with the answer, only ever of the workspace that is open. Only sent when the answer is about particular ones, so not for a total
- `{ "type": "error", "message": "..." }`: something went wrong, including an expired session, no access or a body that breaks the rules above; the message is meant for the user
- `{ "type": "done" }`: always last. An answer that ends without it was cut off.

## What's not here yet

- **No use for `Workspace.defaultPrinterId`.** It is a plain string that nothing reads, and nothing checks that the printer exists.
- **No multi-workspace switching UI.** Someone added to another workspace belongs to more than one, and the API supports that (`workspaceIds: string[]`, explicit `{workspaceId}` in every URL), but the website only ever shows the first. The assistant can look in the others.
- **No server-side pagination on `GET /workspaces/{workspaceId}/spools`.** The endpoint returns every spool in the workspace, and the frontend paginates, searches, and filters client-side. The underlying DynamoDB query pages correctly (no silent truncation), so this is a payload concern rather than a correctness one — the whole workspace crosses the wire on every inventory load. It becomes a real problem somewhere in the low thousands of spools, at which point the fix is cursor pagination (`?limit=&cursor=`, opaque cursor, `hasMore`) *plus* moving search, filtering, and the stat-tile aggregates server-side, since all three currently depend on the client holding the full list.

## Source of truth

This document and `openapi.yaml` are hand-written against the actual handler code, not generated from it, so if they ever drift, the code wins. `handlers/__tests__/api-docs.test.ts` fails when a route, an error code or a spool field is missing from either.

The code is in `handlers/health/`, `handlers/identity/`, `handlers/workspace/`, `handlers/projects/` and `handlers/chat/`. Each response shape is defined by the service that owns the data, in `layers/common/src/domain/`, and mirrored (hand-matched, not shared, since these are two independent TypeScript projects) in `website/src/api/types/`.
