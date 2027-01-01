# Database fields

Every field of every row in [the database](Database.md). A field with a star is always there. The others are left out when nobody filled them in, and never hold a made-up value.

- **IDs** are random, such as `7f3a1c9e-...`.
- **Moments** are text in UTC, such as `2026-03-14T09:26:53.000Z`. **Days** are `2026-03-14`.
- **Weights** are in grams, **temperatures** in Celsius and **lengths** in millimeters, whatever unit someone has chosen to see.
- **Colors** are `#RRGGBB`.

Each row also has `PK`, `SK` and `type`. Those are on the [Database](Database.md) page.

## `SPOOL`

| Field | Type | What it is |
|---|---|---|
| `id` * | ID | |
| `workspaceId` * | ID | Whose it is |
| `brand` * | Text | Such as Prusament |
| `materialType` * | Text | PLA, PETG, ASA and so on |
| `materialName` * | Text | Such as Galaxy Black |
| `tags` * | List | Finishes and properties, as codes: `matte`, `silk`. Can be empty |
| `certifications` | List | Such as `ul_94_v0` |
| `colorHex` | Color | |
| `netWeightG` * | Number | Filament on a full spool |
| `actualNetWeightG` | Number | The same, as the maker weighed this one |
| `emptyContainerWeightG` | Number | The spool without filament |
| `remainingWeightG` * | Number | What's left |
| `weighedAt` | Moment | When someone last set that by hand. [Prints from before it](How-a-print-is-charged.md#when-the-weight-was-set-by-hand) don't count |
| `filamentDiameterMm` * | Number | Usually 1.75 |
| `densityGCm3` | Number | To turn a length into grams |
| `totalLengthMm` | Number | On a full spool |
| `minNozzleTempC`, `maxNozzleTempC` | Number | |
| `preheatTempC` | Number | |
| `minBedTempC`, `maxBedTempC` | Number | |
| `minChamberTempC`, `maxChamberTempC`, `idealChamberTempC` | Number | |
| `maxVolumetricFlowMm3s` | Number | How fast it can melt |
| `partCoolingFanPct` | Number | |
| `dryingTempC`, `dryingTimeMin` | Number | |
| `purchasePriceCents`, `purchaseCurrency` | Number, text | What it cost |
| `purchasedAt`, `vendor` | Day, text | When and where it was bought |
| `storageLocation` | Text | Such as Shelf 2 |
| `status` * | Text | `in_use`, `stored`, `empty` or `archived` |
| `loadedInPrinterId`, `loadedInSlot` | ID, number | Where it is now. Changes together with the `SLOT` row |
| `openedAt` | Day | |
| `brandUuid`, `materialUuid`, `packageUuid`, `instanceUuid` | ID | From its tag. `instanceUuid` is how a printer's tag reader finds it |
| `gtin`, `batchLot`, `serial` | Text | From its tag or label |
| `manufacturedAt`, `countryOfOrigin` | Day, text | |
| `tag` | Group | The NFC tag it was added with: `uid`, `standard`, `writeProtection`, `healthy`, `lastScannedAt`, `lastWrittenAt`, `memoryUsedBytes`, `memoryTotalBytes` |
| `addedBy` * | ID | The person |
| `createdAt` *, `updatedAt` * | Moment | |

## `USAGE_EVENT`

One line in a spool's usage history.

| Field | Type | What it is |
|---|---|---|
| `id` * | ID | |
| `spoolId` *, `workspaceId` * | ID | |
| `occurredAt` * | Moment | For a print, when it ended |
| `usedWeightG` | Number | Below zero when weight was added. Left out on the first line |
| `remainingWeightG` | Number | What was left after it. Worked out again on every read |
| `loggedBy` * | ID | The person or connection |
| `printId`, `printJobName` | ID, text | The print. Left out when the weight was set by hand, like everything below |
| `outcome` | Text | `finished`, `failed`, `cancelled` or `unknown` |
| `durationMin` | Number | |
| `printerId`, `printerName` | ID, text | The name as it was then |
| `slotWord`, `slot` | Text, number | `slot` or `tool`, and which one |
| `flags` | List | [What to check](How-a-print-is-charged.md#flags) |
| `connectionName` | Text | Who reported it. Left out when it was logged by hand |
| `reportedMaterial` | Text | What the printer said, if that isn't the spool's material |

## `PRINTER`

| Field | Type | What it is |
|---|---|---|
| `id` *, `workspaceId` * | ID | |
| `name` * | Text | |
| `slotCount` * | Number | 1 to 20 |
| `slotWord` * | Text | `slot` or `tool` |
| `createdAt` *, `updatedAt` * | Moment | |

## `SLOT`

Only for a slot that has a spool.

| Field | Type | What it is |
|---|---|---|
| `printerId` *, `slot` * | ID, number | |
| `spoolId` * | ID | |
| `loadedAt` * | Moment | |
| `loadedBy` * | ID | The person or connection |

`LOAD` rows have `printerId`, `slot`, `spoolId` and `loadedAt` too, and `unloadedAt` once the spool is out. `SLOTTAG` rows have `printerId`, `slot` and `tagInstanceUuid`.

## `PRINT`

| Field | Type | What it is |
|---|---|---|
| `id` * | ID | Picked by whoever reports it, so sending it twice is harmless |
| `workspaceId` * | ID | |
| `printerId` *, `printerName` * | ID, text | The name as it was then |
| `slotWord` | Text | Left out for a printer with one slot |
| `name` * | Text | Such as `vase.stl` |
| `outcome` * | Text | `finished`, `failed`, `cancelled` or `unknown` |
| `startedAt` | Moment | Not always known |
| `endedAt` *, `recordedAt` * | Moment | When it ended, and when we heard about it |
| `recordedBy` * | ID | The person or connection |
| `connectionName` | Text | Left out when it was logged by hand |
| `parts` * | List | One for each slot: see below |
| `version` * | Number | Goes up with each change, so two changes can't mix |

Each part has `slot`, `materialType` and `charges`, one for each spool that gave filament:

| In a charge | What it is |
|---|---|
| `spoolId` | The spool. `null` while nobody has said which it was |
| `usedWeightG` | What the print used |
| `subtractedWeightG` | What came off the spool. Less, if it ran out or was weighed since |
| `lengthMm` | If the printer reported a length |
| `flags` | What to check |

## `NEEDSPOOL`

A copy of what the Printers page needs to show about a part that waits for a spool. It's deleted once the part has one.

| Field | Type | What it is |
|---|---|---|
| `printId` *, `slot` * | ID, number | Which part of which print |
| `printerId` *, `printerName` *, `slotWord` | ID, text | |
| `name` *, `outcome` *, `endedAt` * | | As on the print |
| `usedWeightG` * | Number | |
| `materialType` | Text | If the printer said so |

## `PROJECT`

| Field | Type | What it is |
|---|---|---|
| `id` *, `workspaceId` * | ID | |
| `name` * | Text | |
| `picture` | Text | The first picture in its files, as text (a data URL) |
| `choices` * | List | For each filament: its `colorHex`, `materialType`, `isStarterColor`, and the `spoolIds` chosen for it |
| `createdAt` *, `createdBy` *, `updatedAt` * | Moment, ID | |
| `version` * | Number | Goes up with each change to the project or its files |

## `PROJECTFILE`

| Field | Type | What it is |
|---|---|---|
| `id` *, `projectId` * | ID | |
| `name` * | Text | Of the file |
| `kind` * | Text | `model` for a 3MF, `sliced` for G-code |
| `bedCount` * | Number | |
| `filaments` * | List | `index`, `colorHex`, `materialType`, `isStarterColor`, the `parts` printed with it, and `onBeds` |
| `beds` * | List | For each sliced bed: its `name` and `number`, the `grams` of each filament, and how many copies are `printed` |
| `copies` *, `bedCopies` | Number, list | How often it's printed, and how often each bed is |
| `printed` * | Number | Copies printed of what isn't in `beds` |
| `picture` | Text | A small one, from the file |
| `modelBytes` | Number | Set once its model is [stored](How-projects-work.md#storing-a-model) |
| `addedAt` *, `addedBy` * | Moment, ID | |

`MODELSTORAGE` has one number, `bytes`: what all models of the workspace take.

## `WORKSPACE`

| Field | Type | What it is |
|---|---|---|
| `id` *, `name` * | ID, text | |
| `ownerId` * | ID | |
| `lowStockThresholdG` * | Number | Starts at 200 |
| `defaultDiameterMm` * | Number | Starts at 1.75 |
| `defaultEmptySpoolWeightG` * | Number | Starts at 215 |
| `defaultPrinterId` | ID | Nothing uses it yet |
| `createdAt` * | Moment | |

## `MEMBERSHIP`

| Field | Type | What it is |
|---|---|---|
| `role` * | Text | `owner`, `admin` or `member` |
| `filamentPermissions` | Group | `create`, `read`, `update` and `delete`, each yes or no. Only counts for a member |
| `joinedAt` * | Moment | |

## `CONNECTION`

| Field | Type | What it is |
|---|---|---|
| `id` *, `workspaceId` *, `name` * | ID, text | |
| `createdBy` *, `createdAt` *, `lastUsedAt` | ID, moment | |
| `secretHash` * | Text | A hash of its key. The key itself isn't stored |
| `seen` * | List | The printers it reported: `id`, `name`, `slotCount`, `slotWord` |
| `matches` * | Group | For each of those, which printer it is here. `null` means left out |
| `matchVersion` * | Number | Goes up with each change to `matches` |

## `USER`

| Field | Type | What it is |
|---|---|---|
| `id` * | ID | The same as in Cognito |
| `name` *, `username` * | Text | |
| `email` *, `emailVerified` * | Text, yes or no | |
| `avatarUrl` | Text | Nothing sets it yet |
| `preferences` * | Group | `weightUnit`, `temperatureUnit`, `lengthUnit`, `currency`, `theme`, `defaultEntryMode`, `materialOrder` |
| `createdAt` * | Moment | |

`USERNAME_RESERVATION` only has `userId`.

## `NOTIFICATION`

| Field | Type | What it is |
|---|---|---|
| `id` *, `workspaceId` * | Text, ID | The `id` starts with the moment, so they sort by time |
| `kind` * | Text | [`needs_spool`, `low_stock` or `check_print`](Notification-rules.md) |
| `createdAt` * | Moment | |
| `printId`, `printName`, `printerName` | ID, text | For a kind that is about a print |
| `spoolId`, `spoolName`, `remainingWeightG` | ID, text, number | For a kind that is about a spool |
| `reasons` | List | What to check, for `check_print` |
| `readAt`, `doneAt` | Moment | Once it's read, and once someone dealt with it |
| `expiresAt` * | Number | Seconds since 1970. DynamoDB deletes it after this |

`NOTIFICATIONSETTINGS` has a yes or no for each kind that someone changed.

## Limits

What you send is checked against these before it's saved.

| What | At most |
|---|---|
| Names of people, printers, brands, shops and places | 80 characters |
| The name of a filament | 120 characters |
| The name of a print, the name of a file | 300 and 200 characters |
| A spool's weight | 25,000 g, and 5,000 g when empty |
| Nozzle temperature, bed temperature | 500 °C, 250 °C |
| Diameter, density | 5 mm, 20 g/cm³ |
| Slots in a printer | 20 |
| Files in a project, beds in a file, copies | 50, 16, 99 |

## Where in the code

- The fields: the service of each kind in [`layers/common/src/domain/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/layers/common/src/domain)
- What the website gets: [`website/src/api/types/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/api/types)
- All the limits: [`limits.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/shared/input-validation/limits.ts)
