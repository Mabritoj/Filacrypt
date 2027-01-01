# Projects plan

Status: phases 1 to 3 and 5 built, phase 4 to do · Jira: IRB-58 · Date: 2026-12-31 · Scope: `website/`, `handlers/projects/`, `handlers/model-cleanup/`, `layers/common/`. Replaces the old `feature/print-file-parser` branch (IRB-21), which won't be ported.

## 1. Summary

A project is something you want to print, made of one or more files. Filacrypt reads each file, lists the filament it needs by color and material, and helps you find spools for it.

> "These parts need 260 g of black PLA. Galaxy Black has 180 g left. Add another spool for the last 80 g: Jet Black is close, and has 640 g."

### Goals

- Drop in files and see what filament they need, without typing anything.
- For each filament, offer the spools you own: right material first, then the nearest color.
- When a file says how many grams it needs, keep suggesting spools until they add up.
- When it doesn't, say nothing about grams and match on color alone.
- Show what is being printed, when the file has it: its picture, and the model in 3D.

### Not in this version

- Estimating grams from the size of a model.
- Holding filament back: a spool picked in one project can be picked in another.
- Marking a file printed by itself when a printer reports it.
- The inventory assistant answering questions about projects.
- Changing colors inside a file, slicing it, or sending it to a printer.
- Keeping sliced files. Only a 3MF is stored, for the 3D view.

## 2. What the files say

| File | Colors and materials | Parts | Grams per color |
|---|---|---|---|
| PrusaSlicer project, `.3mf` | Yes | Yes | No |
| PrusaSlicer sliced, `.gcode` or `.bgcode` | Yes | No | Yes, purge tower included |
| Bambu Studio or OrcaSlicer project, `.3mf` | Yes | Yes | No |
| Bambu Studio or OrcaSlicer sliced, `.gcode.3mf` | Can't be read yet | | |
| Plain model, `.3mf` | Sometimes | Yes | No |

Most can hold a preview picture too. The 3D shapes are only in the 3MF: a sliced file has the printer's movements, not the model.

So a PrusaSlicer project and its sliced file each hold half of the answer. You can add either one alone, or both: the 3MF gives the parts and the sliced file fills in the grams. They count as one file, never twice.

**Several beds.** A PrusaSlicer project can hold several beds, and each is sliced into its own file. So a 3MF can take several sliced files, and their grams are added up. The 3MF says how many beds it has, so the page can tell when some are missing. It also says where each part stands, which gives the filaments of each bed (`reading/bedLayout.ts`).

**Pairing is asked, never assumed.** When the names and filaments fit, the page asks "Is this the sliced version of `lamp.3mf`?".

**A color change partway through a print** (one nozzle, filament swapped by hand) has one total for both colors in the sliced file. A test print that was half black and half orange said "12 g of black". The 3MF lists the change, so both colors are shown, without grams. A sliced file added alone doesn't mention it in its summary, so there its total goes to the first color.

**An incomplete total says so.** If a filament has grams from some files but not from others, or a bed is missing, the row names what isn't counted.

How sure this is:

- **Tested:** a two-color print sliced with PrusaSlicer 2.7.2. Colors, materials and grams were read from both `.gcode` and `.bgcode`, using only what a browser has built in. The color change was tested the same way.
- **Read in PrusaSlicer 2.9.2's source, and tested with a 3MF whose settings were added by hand:** the PrusaSlicer 3MF.
- **Tested with a real project:** Bambu Studio 1.7, with six filaments and 13 parts on one plate, in the list and in the 3D view.
- **Built from the slicers' source, without a real file yet:** several plates and painted parts in Bambu Studio, and everything in OrcaSlicer. Painted PrusaSlicer models are read already.
- **Not read yet:** grams from Bambu Studio and OrcaSlicer, in a sliced `.gcode.3mf` or in a project that was saved after slicing.

**Bambu Studio and OrcaSlicer** save the same kind of project (`reading/bambu.ts`). The settings are JSON, each shape is in a file of its own inside the 3MF, and each plate lists what stands on it. Plates with nothing on them don't count, so if plate 2 is empty, plate 3 is bed 2 in Filacrypt.

## 3. What it looks like

`/projects` lists the projects, with their colors and how many filaments still need a spool. A project's page:

| Desktop | Phone |
|---|---|
| <img src="images/projects/project-desktop.webp" width="520" alt="A project called Desk lamp. Four filaments, each with its color, the parts that use it and the spools chosen for it. Two have enough, and two still need a spool. Below them, the project's two files"> | <img src="images/projects/project-phone.webp" width="200" alt="The same project on a phone, with the spools under each filament"> |

The project and its spools are made up.

- **One row per filament, added up over all files.** Black PLA in three files is one row with one total.
- **The parts are named** when the file has them, otherwise the files are.
- **A row says where it stands:** "Choose a spool", "50 g short", or "Ready". If you own nothing close, it says what to get: "You need 140 g of orange PETG". Without grams it says "Spool chosen", and nothing about an amount.
- **The color or material can be corrected.** People often slice with whatever color the slicer had set. Two rows corrected to the same color and material become one, and keep the spools picked for both.
- **A file has a number of copies**, 1 unless changed, and its grams are multiplied by it.
- **"Mark printed" on a file**, a bed or one copy takes it out of the totals. Its grams have already come off the spools by then, so counting them again would make the project look short.

### Pictures and 3D

- **Picture:** if a file has a preview picture, it is shown on the file and on its project. A file without one shows its colors instead. The browser shrinks the picture before sending it, so it fits in the file's own row.
- **3D view:** a model you can turn, with each part in the color of the spool you picked for it. Before a spool is picked, the part has the color from the file. Only for a 3MF.
  - It opens by itself. The page is there first, with a spinner for the model and one for each filament's picture. The pictures then come in one by one.
  - A stored model can be large, so it's downloaded once: the browser keeps the last five on the device, until the person signs out.
  - On a wide screen the model stays beside the list, so you see its colors change. On a narrower one it's above the list.
  - The model and the files share one place, on two tabs: "3D view" and "Files". "Add files" is beside the tabs. A project without a 3MF has only the files there.
- **What a filament is for:** each filament has a small picture of just its parts. A click on it shows those parts in the large view, with the rest as grey glass.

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

Among spools of the same filament, the one with the least left that still covers the amount comes first, so opened spools are used up.

A spool that would end up nearly empty gets a "Cutting it close" note, because weights are never exact.

A spool picked for two rows of a project counts once, so its grams aren't promised twice. The numbers use what's on the spool now, so they follow every print and weigh-in.

### Which print gets which spool

"180 g and 80 g" sounds like a swap in the middle of a print, but often it isn't one. Each file, bed and copy is a print of its own:

| Print | Black PLA | Spool |
|---|---|---|
| Bed 1 | 150 g | Galaxy Black, 180 g left |
| Bed 2 | 110 g | Jet Black, 640 g left |

So whole prints are fitted onto a spool first. Only when a print can't be done from one spool does the page say that it needs a swap partway through, and which print that is. That can happen even when the spools hold enough together.

## 5. Reading a file

**In the browser, not on the server.** Files can be over 100 MB and a request may be at most 64 KB. Only the result goes to the API: names, colors, materials, grams and a small picture. A 3MF is also stored for the 3D view, which goes straight from the browser to S3 (section 7).

No new dependency: a 3MF is a zip, which browsers can unpack with `DecompressionStream`. Sliced files are read only at the start or the end, where the summary is, so a large one is as fast as a small one.

One module per format, all giving the same result:

```ts
interface ParsedFile {
  name: string;
  kind: 'model' | 'sliced';
  /** How many beds it takes to print. */
  bedCount: number;
  filaments: { index: number; colorHex?: string; materialType?: string; grams?: number; parts: string[] }[];
  picture?: Blob;
}
```

- Only filaments that are used are kept. A project set up for five colors that uses two shows two.
- Supports, infill and painted areas can use another filament than the part itself, so those are read too.
- Material names are translated only where there's no doubt: `FLEX` is TPU. `PA` and `NYLON` don't say which nylon, so those, and unknown ones, are left blank and you choose.
- A file that can't be read says why, and the others are still added.

## 6. Data and API

One table, no new indexes, inside the workspace's folder, so deleting a workspace removes it.

| Item | SK | What it holds |
|---|---|---|
| Project | `PROJECT#{projectId}` | Name, one picture for the list, and the spools picked for each filament |
| File in a project | `PROJECTFILE#{projectId}#{fileId}` | Its name, what it needs, the grams per bed, corrections, its picture, copies, and what is printed |

| Route | What it does |
|---|---|
| `GET /workspaces/{workspaceId}/projects` | All projects |
| `POST /workspaces/{workspaceId}/projects` | Add one |
| `GET /workspaces/{workspaceId}/projects/{projectId}` | One, with its files |
| `PATCH /workspaces/{workspaceId}/projects/{projectId}` | Rename |
| `DELETE /workspaces/{workspaceId}/projects/{projectId}` | Delete it and its files |
| `POST /workspaces/{workspaceId}/projects/{projectId}/files` | Add what was read from a file |
| `PATCH /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}` | Add or remove a bed's grams, set copies, mark printed |
| `DELETE /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}` | Remove a file |
| `POST`, `PUT` and `GET /workspaces/{workspaceId}/projects/{projectId}/files/{fileId}/model` | Ask to store a 3MF, say it's uploaded, and get a link to download it |
| `PUT /workspaces/{workspaceId}/projects/{projectId}/filament` | Set the spools for one filament, or correct its color or material |

- Anyone who can see filament can see projects. Anyone who can update filament can change them.
- **Its own Lambda, `filacrypt-projects`** (`handlers/projects/`). The workspace function already serves 28 routes, and this way only Projects will ever have access to the stored models. It uses the same API, table, authorizer and shared layer.
- A new `project-service` package owns the data. Every field gets a limit, like all other input.
- A new live message, `project.changed`, keeps open pages current.
- Picking a spool changes nothing on the spool. A deleted spool is left out when a project is read, so deleting one doesn't have to touch projects.
- A project change and its files are saved together or not at all. If two people pick for the same filament, the last one counts, and the other sees it at once.
- The 3D view needs a bucket (section 7) and new permissions in the policies that are published by hand. The table stays as it is.
- How the 3D view is made is in section 8.

## 7. Storing models

Built so that it still holds if Filacrypt opens to the public, with many workspaces that must never see each other's files.

**One private bucket, with a folder per workspace:**

```
workspaces/{workspaceId}/projects/{projectId}/{fileId}
```

Not a bucket per workspace: that adds infrastructure for every sign-up, and makes nothing safer when every request is checked anyway. S3 has no practical limit on how much one bucket holds.

### Who can reach a file

1. The browser asks the API for a file. The permission authorizer checks that the person is in that workspace, like for every other route.
2. The Projects function builds the key itself from the checked workspace ID and the saved file. It never accepts a key or path from the browser.
3. It returns a link that works for that one file, for a few minutes. The browser uploads to or downloads from S3 directly.

The bucket blocks all public access, allows HTTPS only and encrypts what it holds. Only the Projects function's role can read or write files. One other function, which clears up after a deleted workspace, can only list and delete.

### Limits and cleanup

| What | How |
|---|---|
| Size of one file, 200 MB | Part of the signed upload: S3 takes only the exact size that was asked for |
| Space per workspace, 5 GB | A total kept in the table. It's checked before an upload, and again when it's done, in the same step that saves the file |
| Uploads nobody finished | They land in a `pending/` folder first, which S3 empties by itself after a day |
| Deleted files, projects, workspaces and accounts | Their files are deleted too. Accounts and their workspaces are deleted by the identity function, which can't touch the bucket. It starts `filacrypt-model-cleanup`, which deletes the folder in the background and is tried again if it fails. The rest of the asynchronous account deletion is still IRB-20 |
| Files that aren't what they claim | Only ever read in the browser as data. Served from S3's own address and never from the website's, so a file can't run as part of Filacrypt |

### Why the whole 3MF

Storing only the shapes was looked at too. For a real file of 58 MB they would take an estimated 35 MB, and a later version of Filacrypt couldn't read anything new from an old file. So the file is stored as it is.

### When there are many users

These can be added later without moving any files:

- CloudFront in front of the bucket, with signed links, if downloads get large.
- Credentials that only work for one workspace's folder, made per request. A second lock, in case a bug ever builds the wrong key.
- A malware scan of uploads, and an encryption key per customer, if a customer asks for it.

## 8. Showing a model in 3D

**Decided: both the reading and the drawing are our own**, without a new package. This is what it was weighed against.

Two jobs that can be chosen separately: getting the shapes and colors out of the 3MF, and drawing them.

### Reading

No library found does this job. three.js has a 3MF loader, but slicers keep their colors in files of their own that it doesn't look at. A two-color PrusaSlicer file comes out all white. Filacrypt already reads those colors, and painted ones.

Measured in Chromium on a computer, with models made for the test, painted in two colors:

| Triangles | three.js loader | Our own (trial version) |
|---|---|---|
| 200,000 | 0.9 s, all white | 0.1 s, in color |
| 1,000,000 (86 MB unpacked) | 5.2 s, all white, page frozen meanwhile | 0.4 s, in color |

### Drawing

Download size of a minimal viewer that turns and zooms, packed:

| Option | Size | License | Notes |
|---|---|---|---|
| **Our own, on WebGL 2** | 2 kB in the trial | ours | Does only what we need. We look after it |
| OGL | 16 kB | Unlicense | Small, but few people maintain it |
| three.js | 141 kB | MIT | The standard. Worth it for clicking parts, shadows or measuring |
| react-three-fiber with drei | 258 kB | MIT | three.js, written as React components |
| model-viewer | 324 kB | Apache 2.0 | Shows only glTF files, so every model would have to be converted |
| Babylon.js | 374 kB | Apache 2.0 | A game engine |

The view needs few things: turn, zoom, one light, and a color per filament that changes when a spool is chosen. The trial version does all of it, reading included, in about 145 lines.

- **What we'd take on:** touch gestures, keyboard control, and the browser taking the graphics memory back.
- **A file isn't trusted.** Someone else in the workspace may have added it, and it opens by itself. So there's a limit to the triangles, corners and parts it may have, also when a small file unpacks into a huge one or repeats its parts over and over. Past it, the page says that the model has too much detail.
- **If it turns out to be too little,** three.js can take over the drawing. The reading gives plain lists of numbers, which it accepts as they are.
- **Work that no option saves:** parts placed and turned on a bed, and triangles that are painted in several colors, which have to be cut up first.
- **Tested on two real PrusaSlicer files** of 58 MB and 3.6 million triangles each: read in about 2 seconds in Chromium on a computer.
- **Not tried yet:** a real phone or tablet, and a real painted model.

## 9. Phases

| Phase | What you can do after it | Points | Stories |
|---|---|---|---|
| **1. Read files** | Read PrusaSlicer projects and sliced files, tested on real ones. Nothing to see yet | 5 | IRB-59 |
| **2. Projects** | Add projects and files, and see the filament they need. API (5), pages (5), pictures (2), sliced files and copies (2) | 14 | IRB-60 to IRB-62, IRB-68 |
| **3. Matching** | Get spools suggested by color and material, and pick them until they add up. Color distance (2), picking (5), which print gets which spool (2) | 9 | IRB-63, IRB-64, IRB-69 |
| **4. More files** | Bambu Studio, OrcaSlicer and painted models | 5 | IRB-65 |
| **5. 3D view** | Turn the model around in the colors of your spools. Storing models (5), showing them (5) | 10 | IRB-66, IRB-67 |

Phase 5 was built before phase 4, to see Projects as a whole first.

## 10. Decisions

Settled on 2026-12-30:

1. Built from scratch instead of porting the old branch.
2. A file without grams is matched on color, and grams aren't mentioned.
3. When a spool doesn't have enough, more are suggested until they add up.
4. A project holds several files.
5. What the file can show is shown: its picture, and the model in 3D.
6. Projects has its own Lambda.
7. "Mark printed", correcting a color, and not holding filament back between projects.
8. A 3MF takes one sliced file per bed, and a file can be printed several times.
9. Whole prints are fitted onto a spool before suggesting a swap.

Settled on 2026-12-31, with phase 5:

10. The 3D view is our own, without a library.
11. The whole 3MF is stored, up to 200 MB each and 5 GB for a workspace.
