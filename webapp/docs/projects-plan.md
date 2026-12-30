# Projects plan

Status: for review, nothing built · Date: 2026-12-30 · Scope: `website/`, `handlers/workspace/`, `layers/common/`. Replaces the old `feature/print-file-parser` branch (IRB-21), which won't be ported.

## 1. Summary

A project is something you want to print, made of one or more files. Filacrypt reads each file, lists the filament it needs by color and material, and helps you find spools for it.

> "These parts need 260 g of black PLA. Galaxy Black has 180 g left. Add another spool for the last 80 g: Jet Black is close, and has 640 g."

### Goals

- Drop in files and see what filament they need, without typing anything.
- For each filament, offer the spools you own: right material first, then the nearest color.
- When a file says how many grams it needs, keep suggesting spools until they add up.
- When it doesn't, say nothing about grams and match on color alone.

### Not in this version

- Estimating grams from the size of a model.
- Printing a file more than once in a project. Until then, add it again.
- Holding filament back: a spool picked in one project can be picked in another.
- Changing colors inside a file, slicing it, or sending it to a printer.
- Keeping the files. Filacrypt saves what it read, not the file.

## 2. What the files say

| File | Colors and materials | Parts | Grams per color |
|---|---|---|---|
| PrusaSlicer project, `.3mf` | Yes | Yes | No |
| PrusaSlicer sliced, `.gcode` or `.bgcode` | Yes | No | Yes, purge tower included |
| Bambu Studio or OrcaSlicer project, `.3mf` | Yes | Yes | Only once sliced |
| Plain model, `.3mf` | Sometimes | Yes | No |

So a PrusaSlicer project and its sliced file each hold half of the answer. You can add either one alone, or both: the 3MF gives the parts and the sliced file fills in the grams. They count as one file, never twice.

How sure this is:

- **Tested:** a two-color print sliced with PrusaSlicer 2.7.2. Colors, materials and grams were read from both `.gcode` and `.bgcode`, using only what a browser has built in.
- **Read in PrusaSlicer 2.9.2's source, and tested with a 3MF whose settings were added by hand:** the PrusaSlicer 3MF.
- **Read in the slicers' source only:** Bambu Studio and OrcaSlicer files, and painted models. These need a real file before their story is done.

## 3. What it looks like

`/projects` lists the projects, with their colors and how many filaments still need a spool. A project's page:

| Desktop | Phone |
|---|---|
| <img src="images/projects/project-desktop.webp" width="520" alt="A project called Desk lamp. Four filaments, each with its color, the parts that use it and the spools chosen for it. One is 50 g short. Below them, the project's three files"> | <img src="images/projects/project-phone.webp" width="200" alt="The same project on a phone, with the spools under each filament"> |

These are mockups made with the app's own components. The project and its spools are made up.

- **One row per filament, added up over all files.** Black PLA in three files is one row with one total.
- **The parts are named** when the file has them, otherwise the files are.
- **A row says where it stands:** "Choose a spool", "50 g short", or "Ready". Without grams it says "Spool chosen", and nothing about an amount.
- **The color or material can be corrected.** People often slice with whatever color the slicer had set.
- **"Mark printed" on a file** takes it out of the totals. Its grams have already come off the spools by then, so counting them again would make the project look short.

## 4. Finding a spool

Choosing opens the same panel as the Printers page, with search, grouped like this:

| Group | What is in it |
|---|---|
| **Close matches** | Same material, near color. Nearest first |
| **Same material** | The other colors |
| **Other materials** | Everything else, for when you know better than the file |

Each spool shows what's left and where it is. Empty and archived spools aren't offered.

### What "near" means

The color groups used for search today are too coarse: Galaxy Black (`#26272f`) counts as gray. So this needs a distance between two colors, as the eye sees them (OKLab), with two adjustments:

- Differences among dark colors count for less, because dark plastics look alike.
- A difference in tint counts for more than one in lightness.

Tried on black, nearest first: Jet Black, Soft Black, Galaxy Black, dark brown, dark green, anthracite, navy. The exact cut-off for "close" will be set in a test that lists real filament colors and the order they should come in.

Color is only a guide. Hex values on spools are approximate, and silk or glitter looks different from matte.

### When one spool isn't enough

Only for a filament with grams:

1. Pick a spool. It covers as much as it has left.
2. If that is too little, the row says how much is missing and suggests the next one: the same filament first, then the color nearest to what you picked, so the join shows least.
3. Repeat until it adds up. You can stop earlier, and the row stays "short".

Among spools of the same filament, the fullest use of what's open comes first: the smallest one that still covers the amount.

A spool picked for two rows of a project counts once, so its grams aren't promised twice. The numbers use what's on the spool now, so they follow every print and weigh-in.

## 5. Reading a file

**In the browser, not on the server.** Files can be over 100 MB and a request may be at most 64 KB. This way there's no upload, no file storage to pay for or clean up, and your models never leave your computer. Only the result is sent: names, colors, materials and grams.

No new dependency: a 3MF is a zip, which browsers can unpack with `DecompressionStream`. Sliced files are read only at the start or the end, where the summary is, so a large one is as fast as a small one.

One module per format, all giving the same result:

```ts
interface ParsedFile {
  name: string;
  slicer?: string;
  filaments: { index: number; colorHex?: string; materialType?: MaterialType; name?: string; grams?: number; parts: string[] }[];
}
```

- Only filaments that are used are kept. A project set up for five colors that uses two shows two.
- Supports, infill and painted areas can use another filament than the part itself, so those are read too.
- An unknown material is left blank and you choose it. It is never guessed.
- A file that can't be read says why, and the others are still added.

## 6. Data and API

One table, no new indexes, inside the workspace's folder, so deleting a workspace removes it.

| Item | SK | What it holds |
|---|---|---|
| Project | `PROJECT#{projectId}` | Name, and the spools picked for each filament |
| File in a project | `PROJECTFILE#{projectId}#{fileId}` | Its name, what it needs, corrections, and whether it's printed |

| Route | What it does |
|---|---|
| `GET /workspaces/{workspaceId}/projects` | All projects |
| `POST /workspaces/{workspaceId}/projects` | Add one |
| `GET /workspaces/{workspaceId}/projects/{projectId}` | One, with its files |
| `PATCH /workspaces/{workspaceId}/projects/{projectId}` | Rename |
| `DELETE /workspaces/{workspaceId}/projects/{projectId}` | Delete it and its files |
| `POST /workspaces/{workspaceId}/projects/{projectId}/files` | Add what was read from a file |
| `PATCH /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}` | Add grams, correct a color, mark printed |
| `DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}` | Remove a file |
| `PUT /workspaces/{workspaceId}/projects/{projectId}/spools` | Set the spools for one filament |

- Anyone who can see filament can see projects. Anyone who can update filament can change them.
- A new `project-service` package owns the data. Every field gets a limit, like all other input.
- A new live message, `project.changed`, keeps open pages current.
- Picking a spool changes nothing on the spool. Deleting a spool takes it out of the projects that use it.
- Nothing changes in IAM, the table or the pipeline.

## 7. Phases

| Phase | What you can do after it | Points |
|---|---|---|
| **1. Read files** | Read PrusaSlicer projects and sliced files, tested on real ones. Nothing to see yet | 5 |
| **2. Projects** | Add projects and files, and see the filament they need. API (5), pages (5) | 10 |
| **3. Matching** | Get spools suggested by color and material, and pick them until they add up. Color distance (3), picking (5) | 8 |
| **4. More files** | Bambu Studio, OrcaSlicer and painted models | 3 |

## 8. Decisions

Settled on 2026-12-30:

1. Built from scratch instead of porting the old branch.
2. A file without grams is matched on color, and grams aren't mentioned.
3. When a spool doesn't have enough, more are suggested until they add up.
4. A project holds several files.

Proposed here, open to change: "Mark printed", correcting a color, and not holding filament back between projects.
