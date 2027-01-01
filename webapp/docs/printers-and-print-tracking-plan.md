# Printers and print tracking plan

Status: agreed, being built · Jira: IRB-30 · Date: 2026-12-28 · Scope: `handlers/`, `layers/common/`, `website/`, and later a separate Prusa Connect Local plugin. Built so far: phases 1 to 3.

## 1. Summary

When a print finishes, the spool it used should lose the right number of grams, and the spool's history should say which print took them. Three things are missing today: Filacrypt doesn't know about printers, it doesn't know which spool is in which printer, and nothing can report a print to it.

The plan adds three pieces, none of them tied to a printer brand:

1. **Printers with slots.** A printer has a name and a number of slots: 1 for a single extruder, 5 for an MMU, 8 for an INDX.
2. **Loaded in.** You pick the spool for a slot once, when you load it. You don't pick again for each print.
3. **Record a print.** One API call that says "this printer finished this job and used this much per slot". Filacrypt works out the spool, subtracts the grams and adds the history row.

A plugin for Prusa's self-hosted Connect Local then makes that call by itself. A form, or an OctoPrint, Klipper or Bambu integration later, uses the same call.

### Goals

- A finished, failed or cancelled print updates every spool it used, once and only once.
- Choosing a spool takes two taps from the Printers page, on a phone next to the printer.
- It works for spools without tags. A tag only saves the picking.
- The first two phases are useful without any plugin.

### Not in this version

- Live weight while a print runs.
- Sending spools or weights from Filacrypt to Connect Local or to the printer.
- Filament used outside prints (loading, purging by hand). A weigh-in corrects for it.
- Recognizing a tag or QR code scanned with a phone, to jump to its Load button.
- The inventory assistant answering "what is loaded where?".
- Notifications, and pages that update by themselves the moment something changes. Both are planned in [live-updates-and-notifications-plan.md](live-updates-and-notifications-plan.md).

## 2. How it works day to day

| You do | Filacrypt does |
|---|---|
| Load a spool into the printer, then tap the slot on the Printers page and pick it | Marks the spool as loaded there. The weight doesn't change |
| Print as many times as you like | After each print, subtracts the grams per slot and adds a history row to each spool used |
| Swap the spool | Tap the slot, pick the new one. The old one is unloaded for you |
| Load a tagged spool on a printer with a tag reader | Sets the slot by itself (phase 4) |
| Forget to pick | The print waits under "needs a spool" until you choose one. Nothing is guessed |

What to expect from the printers this was planned around:

| Printer | Slots | Tag reader | Picking the spool |
|---|---|---|---|
| CORE One Gen 2 | 1 | Yes | Automatic for tagged spools, by hand for the rest |
| CORE One L with INDX | 8 | Not supported by the firmware on INDX yet | By hand |
| MK3.9 with MMU | 5 | Off while the MMU is on | By hand |

### How a print finds its spool

Every spool has an ID that Filacrypt gives it when it is added, with or without a tag. The printer never knows that ID. It reports only a printer, a slot and an amount, and Filacrypt looks up which spool it was told is in that slot:

| Step | What is known |
|---|---|
| You add a spool | Filacrypt gives it the ID `7f3a...` |
| You pick it for tool 3 | Filacrypt saves "CORE One L, tool 3 = `7f3a...`" |
| The print finishes | The printer reports "CORE One L, tool 3, 14.08 m" |
| Filacrypt looks up tool 3 | It finds `7f3a...` and subtracts 42 g from that spool |

So two spools of the same filament never get mixed up, as long as the right one was picked. A tag has an ID of its own, saved with the spool when the tag is scanned. When the printer reports it, Filacrypt finds the spool from that instead.

The limit of this: Filacrypt trusts the pick. After a spool swap nobody recorded, the old spool is charged, and only a different material gives it away.

## 3. Printers page

`/printers`, linked from the top bar of every signed-in page, next to Inventory. The page answers two questions at a glance: what is loaded, and what needs me?

![Printers page on a desktop: three printers with their spools drawn in color, an empty slot, and one print that needs a spool](images/printers/printers-desktop.webp)

- **The spool drawing is the interface.** Each slot shows `SpoolGraphic`: the filament color, wound as full as the spool is. You can match it to the shelf without reading.
- **Every slot is one large button.** A loaded slot opens the change panel. An empty slot is dashed and says "Load a spool".
- **Color is never the only signal.** Name, material and grams are always written out, and a low spool gets a "Low" badge using the workspace's own low stock threshold.
- **Each printer has its own row**, at every screen size. On a desktop its name is on the left and its slots run to the right in the same eight columns for every printer, so slot 3 is always in the same place. A printer with more than eight slots wraps to a second line.
- **"Needs a spool" sits on top only when there is something in it.** It is the one yellow thing on the page. It appears when a print is reported and Filacrypt can't tell what to charge: the slot was empty for the whole print, no spool has the tag that was read, or the printer isn't matched yet. In a multicolor print only the part without a spool waits. Choosing a spool subtracts the grams, adds the history row and clears it.
- **The printer's own word is used.** Slots can be called "slot" or "tool", chosen when the printer is added.

On a tablet the eight tools become an even 4 by 2 grid. On a phone each slot becomes a line at least 64px high, so all 14 slots can be scanned with a thumb.

| Tablet | Phone |
|---|---|
| <img src="images/printers/printers-tablet.webp" width="460" alt="Printers page on a tablet, with eight tools in two rows of four"> | <img src="images/printers/printers-phone.webp" width="230" alt="Printers page on a phone, with one line per slot"> |

The images here are mockups made with the app's own colors, fonts and spool drawing. The filaments in them are made up.

Light theme:

![Printers page in the light theme](images/printers/printers-light.webp)

### Loading a spool

Tapping a slot opens a `SidePanel` (full screen on a phone). One tap on a spool loads it and closes the panel. There is no Save button.

![Load panel open for tool 2, listing spools in groups](images/printers/load-spool.webp)

On a phone, the load panel and the spool page:

<img src="images/printers/load-phone.webp" width="230" alt="Load panel filling a phone screen"> <img src="images/printers/usage-phone.webp" width="230" alt="Spool page on a phone, with Loaded in and the usage history">

- Order: spools used in this slot before, then spools that aren't loaded, then spools in another slot. Each says where it is.
- Picking a spool from another slot moves it. If that empties a slot elsewhere, a confirmation names both printers first.
- Empty and archived spools are left out.
- When two spools have the same brand, name and material, each also shows when it was opened or added, and its batch number if it has one, so you can tell them apart.
- "Unload" and "Open spool" are at the top for the spool that is there now.
- With one or no spools in the inventory, the panel links to "Add spool" instead of showing an empty list.

### Adding a printer

A small `Modal`: name, number of slots (1 to 16, with quick choices 1, 5 and 8), and "slot" or "tool". With no printers yet, the page is an `EmptyState` that explains the point in a sentence and has the same button. Removing a printer asks first, unloads its spools without changing their weights, and leaves its past prints in the history under its name. There is no archive: added back, it is a new printer, so its spools are loaded again and "used in this slot before" starts empty. Renaming a printer or changing its slots never needs removing it.

### States to build

| State | What shows |
|---|---|
| Loading | Card outlines, so the page doesn't jump |
| No printers | Empty state with "Add printer" for an owner or admin. Others are told to ask one |
| Can view but not update filament | Same page, slots aren't buttons |
| Load failed | `ErrorMessage` in the panel. The slot goes back to what it was |
| Someone else changed the slot first | "This slot was just changed", with the new contents |

### Components

Existing: `Card`, `SpoolGraphic`, `Badge`, `SidePanel`, `SearchInput`, `Chip`, `Modal`, `ConfirmDialog`, `Menu`, `EmptyState`, `Alert`, `Button`. New: `SlotTile` in `features/printers/`, and Inventory and Printers links in `AppHeader`. The header is already tight on a phone, where the wordmark hides and "Add spool" becomes an icon with a label for screen readers. The breadcrumb is no longer in the bar but on a line of its own under it, so the bar holds at 320px on every page.

## 4. Spool page and inventory

![Spool page with a "Loaded in" row and the usage history](images/printers/usage-history.webp)

- **"Weight history" becomes "Usage history".** It also lists the day the spool was added and weigh-ins by hand, so "print history" would be too narrow.
- A print row has the date, the model name, printer and slot, how long it took, grams used and grams left. Anything but a clean finish says so: Failed, Cancelled.
- Cancelled prints in a row fold into one line, such as "3 cancelled prints, 14 g", which opens to show each one.
- The name is the STL's when the printer reports object names ("drawer-front.stl and 3 more"), otherwise the sliced file's name.
- A print with several colors adds one row to each spool, with only that spool's grams.
- A row can carry a warning with a fix: "Spool changed during this print", "Printer reported PETG", "Restarted, may be incomplete". Its menu has "Move to another spool".
- **"Loaded in"** gets its own line on the spool, with Load, Move and Unload. Inventory cards show the printer's name as a small label.

### A weight that changes while you adjust it

The weight slider saves the exact weight you set. If a print is recorded while the slider is open, saving would undo that print's subtraction. The save therefore carries the weight the slider started from, and the server answers 409 if it has moved. The slider then says "This spool's weight just changed" beside it and shows the new number. The edit form doesn't need this: it saves only the fields that were changed.

### Keeping pages current

The website loads spools once and keeps them until the page is reloaded. That worked while every change was made in the app, but a printer changes weights in the background. Spools, usage history, printers and "needs a spool" are therefore fetched again when you come back to the tab. There is no polling. Updating a page that is already open is part of live updates.

## 5. Data

One table, no new indexes. Everything new is inside the workspace partition, so deleting a workspace already removes it.

| Item | PK | SK | Owner |
|---|---|---|---|
| Printer | `WORKSPACE#{workspaceId}` | `PRINTER#{printerId}` | printer-service |
| What is in a slot now | `WORKSPACE#{workspaceId}` | `SLOT#{printerId}#{slot}` | printer-service |
| What was in a slot, and when | `WORKSPACE#{workspaceId}` | `LOAD#{printerId}#{slot}#{loadedAt}` | printer-service |
| Print | `WORKSPACE#{workspaceId}` | `PRINT#{printId}` | print-service |
| Part of a print with no spool | `WORKSPACE#{workspaceId}` | `NEEDSPOOL#{printId}#{slot}` | print-service |
| The tag last read in a slot | `WORKSPACE#{workspaceId}` | `SLOTTAG#{printerId}#{slot}` | printer-service |
| Connection (access token) | `WORKSPACE#{workspaceId}` | `CONNECTION#{connectionId}` | connection-service |

Slots are numbered from 1 and zero-padded in keys (`01` to `16`).

```ts
interface Printer { id: string; workspaceId: string; name: string; slotCount: number; slotWord: 'slot' | 'tool'; createdAt: string; updatedAt: string }
interface Slot { printerId: string; slot: number; spoolId: string; loadedAt: string; loadedBy: string }
interface Load { printerId: string; slot: number; spoolId: string; loadedAt: string; unloadedAt?: string }
```

**Spool** already has an unused `loadedInPrinterId`. It gains `loadedInSlot`. Both are set only by loading and unloading, so `loadedInPrinterId` leaves the list of fields a spool `PATCH` accepts.

**Usage event** already has unused `printJobName`, `durationMin` and `printerId`. It gains `printId`, `slot`, `printerName` (kept as it was, for removed printers), `outcome` and `flags`.

### Loading is one transaction

Loading spool X into slot B may touch slot A where X was, and spool Y that was in B. All of it is one `transactWrite`: both slots, both spools, the two `LOAD` records that end and the one that starts. Each write is conditional on what was read, so two people loading at once can't leave a spool in two slots or two spools in one. The loser gets a 409 and sees the new contents.

Loading sets the spool's status to `in_use`, unloading to `stored`, or to `empty` at 0 g. Unloading never asks where the spool is going: `storageLocation` is kept, and the app assumes the spool goes back there. Deleting a spool unloads it first, and is refused if it was loaded again in between.

## 6. Recording a print

`POST /workspaces/{workspaceId}/prints`

```json
{
  "printId": "0b0f6f5e-3b0e-4a55-9a0e-6f2f2d1c9a11",
  "printerId": "prn_123",
  "name": "bracket.stl",
  "outcome": "finished",
  "startedAt": "2026-12-28T17:02:11Z",
  "endedAt": "2026-12-28T19:12:40Z",
  "used": [
    { "slot": 1, "lengthMm": 14080, "materialType": "PLA" },
    { "slot": 3, "grams": 6.2, "tagInstanceUuid": "5d0c..." }
  ]
}
```

`outcome` is `finished`, `failed`, `cancelled` or `unknown`. Each slot has either `grams` or `lengthMm`. A caller may name the `spoolId` itself, which the "Log a print" form does.

**1. Which spool?** First match wins:

1. `spoolId`, if given.
2. The spool with that `tagInstanceUuid`, if exactly one has it.
3. The spool that was in the slot when the print **started**, from the `LOAD` records. Not the one there now: a report can arrive hours late.
4. If the slot was empty at the start, the first spool loaded into it before the print ended.
5. None: the part goes to "needs a spool".

**2. How many grams?** `grams` as given, or from the length:

> grams = length in cm × π × (diameter in cm ÷ 2)² × density

14.08 m of 1.75 mm PLA is 42 g. The density is the spool's own, or a standard value for its material (1.24 for PLA). A print is subtracted from the current weight. The server never takes a "grams left" from a printer.

**3. Save it all, or nothing.** The print, each spool's new weight, each usage event and any "needs a spool" items are one transaction, two items per slot plus the print. Slots that turn out to be the same spool are subtracted together. It holds only if no print with that ID exists and the spools' weights are still what was read. If a weight moved, it reads again and retries.

**4. Answer.** 201 with what was charged to which spool, or 200 with the original result if the print was already recorded. Sending the same print twice is always safe.

### When things go wrong

| Situation | What happens |
|---|---|
| Same print sent twice | Recorded once |
| Filacrypt or the internet is down | The plugin keeps the print and retries. `startedAt` makes a late report land on the right spool |
| You weighed the spool after the print ended, before the report came | The row is added without subtracting again, since the scale already knew |
| You weighed the spool during the print | Subtracted in full, and flagged for checking |
| Wrong spool was charged | "Move to another spool" gives the grams back and charges the right one, in one transaction |
| Spool changed mid-print | Charged to the first spool and flagged. Moving can take part of the grams |
| Uses more than was left | Weight stops at 0 and the row is flagged |
| Printer says PETG, spool is PLA | Charged and flagged |
| Printer restarted mid-print | Its counter starts over, so the row is flagged as possibly incomplete |
| Printer that hasn't been matched yet, or a slot it doesn't have | "Needs a spool" |
| Printer that was removed from Filacrypt, or left out on purpose | Ignored, including prints reported late, until it is matched again |
| Print cancelled early | Only what it had used is subtracted, not what the file would have needed |

## 7. API routes

| Route | Who |
|---|---|
| `GET /workspaces/{workspaceId}/printers` (with slots) | Can view filament · connection |
| `POST /workspaces/{workspaceId}/printers` | Owner or admin |
| `PATCH`, `DELETE /workspaces/{workspaceId}/printers/{printerId}` | Owner or admin |
| `GET /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}` (with the spools used there before) | Can view filament |
| `PUT`, `DELETE /workspaces/{workspaceId}/printers/{printerId}/slots/{slot}` | Can update filament · connection |
| `POST /workspaces/{workspaceId}/prints` | Can update filament · connection |
| `GET /workspaces/{workspaceId}/prints/needs-spool` | Can view filament |
| `PUT /workspaces/{workspaceId}/prints/{printId}/slots/{slot}/spool` (choose or move) | Can update filament |
| `GET`, `POST /workspaces/{workspaceId}/connections` | Owner or admin |
| `PATCH` (match printers), `DELETE /workspaces/{workspaceId}/connections/{connectionId}` | Owner or admin |
| `PUT /workspaces/{workspaceId}/connections/{connectionId}/printers` (printers the plugin sees) | That connection only |

All are served by the workspace handler, one orchestrator each. Fewer slots than are loaded is a 409 until those are unloaded. Every new route follows the input rules in IRB-23 from the start: unknown fields refused, every bad field listed, lengths capped.

## 8. Connections

A plugin can't sign in with an email code, so it needs its own key. The website is the only thing that can call the API today: the permission authorizer accepts Cognito tokens and nothing else.

- Account settings gets a **Connections** tab for owners and admins. "Add connection" shows a connection code once, to paste into the plugin. The list shows each connection's name, when it was last used, and "Disconnect".
- The code holds the API address, the workspace and a random 256-bit secret. Only a SHA-256 hash of the secret is stored, inside the workspace's partition. The path already names the workspace, so checking a key is one read.
- A connection can do four things: say which printers it sees, read Filacrypt's printers, set a slot, and record a print. It can't read the inventory, members or settings. The authorizer's route table says which routes accept one, and the default is no.
- It belongs to the workspace, not a person, so it keeps working when someone leaves. History rows show the connection's name.
- The secret is never logged. Disconnecting takes effect on the next request, because authorizer results aren't cached.
- **Matching printers.** The plugin reports the printers it sees, and you match each one to a Filacrypt printer in the same tab, once, or leave it out. Removing a printer from Filacrypt leaves it out, so its prints don't pile up under "needs a spool".
- **A connection uses its own IDs for printers**, and Filacrypt translates them. So the plugin needs no list of matches, and a new match applies to the next thing it sends. Prints from a printer nobody matched yet wait under "needs a spool", unless a tag says which spool it was.

## 9. Prusa Connect Local plugin

A separate Go repository, built on Prusa's plugin SDK. Data goes one way: printer, Connect Local, plugin, Filacrypt. The plugin only calls out over HTTPS, so nothing on the home network is opened up, and it needs only permission to observe printers.

1. When a print ends, Connect sends one `job.settled` event with the job ID, times and outcome.
2. The plugin compares each slot's filament counter with its value when the print started. That gives millimeters per slot, where the event itself only has a total for the whole print.
3. It saves the report to its own queue on disk, sends it, and removes it once Filacrypt answers. It can't rely on Connect to repeat events for long.
4. When the reader sees a tagged spool, the plugin sends the tag's ID for that slot and Filacrypt finds the spool. If no spool has that tag, or more than one does, the slot is emptied, so the print asks for a spool instead of charging the previous one.

### What we know, and what we don't

Read in the source of Connect Local 0.1.0 (a public beta) and printer firmware 9.2.0. **None of it has been tried on a printer.**

| Claim | Confidence |
|---|---|
| One event per finished, failed or cancelled print | High: documented, and in the source |
| Counters per MMU slot and per INDX tool | Medium: the firmware builds for these printers have them, and Prusa's recorded MMU data shows them |
| The counters match a scale closely enough | Unknown |
| Purge towers and MMU loading are counted | Unknown |
| STL names arrive | Medium: only if the slicer wrote them into the file |
| Spool changes during a print can be seen | Medium. A known firmware bug charges the whole print to the first spool's tag, so the tag's own weight is only a cross-check |

**Trial prints settle this before the plugin is written:** a two-color print on the MMU, a multi-tool print on the INDX, a single one on the CORE One, and one cancelled within the first 20 minutes, each weighed before and after. They need only Connect Local running, so they can happen at any time. If the counters turn out wrong, the fallback is the slicer's estimate per slot, scaled by progress for cancelled prints. Phases 1 to 3 don't change either way.

Two risks to accept: Connect Local is a beta and its plugin API may change, and its license restricts commercial use. If Filacrypt becomes a paid product, ask Prusa first. Keeping the plugin in its own repository limits both.

## 10. Phases

| Phase | What you can do after it | Stories |
|---|---|---|
| **1. Printers and loading** | See what is in every printer, and load, change and unload spools | IRB-31 to IRB-36 |
| **2. Print history** | Log a print by hand, per slot, and have the weights and history follow | IRB-37 to IRB-40 |
| **3. Connections** | Let another program report prints safely | IRB-41 to IRB-43 |
| **4. Prusa plugin** | Nothing: prints report themselves | IRB-44 to IRB-46 |

Each phase ships on its own. A new route means `template.yaml`, the authorizer's route table, `openapi.yaml` and `docs/api.md` in one commit, which the existing tests enforce. The new layer packages (`printer-service`, `print-service`, `connection-service`) go in `tsconfig.json` and the `External` lists. No IAM, table or pipeline changes are expected.

## 11. Decisions

Settled in review on 2026-12-28:

1. **Failed and cancelled prints** subtract what they actually used.
2. **Unloading** doesn't ask where the spool is going. It is assumed to be at the location already on the spool.
3. **Loading** is open to anyone who can update filament. Only owners and admins add or remove printers.
4. **Removing a printer** is final. It can be added back as a new one.
