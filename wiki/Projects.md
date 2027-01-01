# Projects

A project tells you which of your spools to use for a print. You add the files from your slicer, and Filacrypt lists the colors and materials they need, with the closest spools you own.

```mermaid
flowchart LR
    F["3MF or sliced file"] -->|read in your browser| N["Colors, materials, grams"]
    N --> R["One row for each filament"]
    S["Your spools"] --> R
    R --> C["You choose spools until it's enough"]
```

## What is read from a file

| File | What it tells |
|---|---|
| **3MF project** (`.3mf`) | Colors, materials, the parts printed with each, how many beds and which filaments each one uses, and a picture |
| **Sliced file** (`.gcode`, `.bgcode`) | Colors, materials, a picture, and how many grams each filament takes |

A 3MF has no grams, because nothing is sliced yet. Without grams, a project only matches colors. Add the sliced files of the same project, and it also tells you if a spool is enough.

Your browser reads the file. What was read is saved, with a small picture. A 3MF is stored too, so you can [look at it in 3D](#the-3d-view) later and on another device. Sliced files are never uploaded.

| Slicer | 3MF project | Sliced file |
|---|---|---|
| **PrusaSlicer** | Yes | Yes |
| **Bambu Studio, OrcaSlicer** | Yes | Not yet, so a project from these only matches colors |

## How filaments become rows

Files that need the same color and material share one row, and their grams are added up. A bed you print twice counts twice. What is marked as printed doesn't count any more.

If a color or material is wrong, click the color to change it. That changes it in every file of the project. When the corrected one is in the project already, the two rows become one.

## By bed

With several beds, the tab **By bed** shows what to have in the printer for each of them: its filaments, the spools you chose, and where those are. A project with 10 colors may need only 5 at a time. Each bed has a small picture of what's on it. Click it, and the [3D view](#the-3d-view) shows only that bed. The tab opens with the first bed shown, and later with the one you looked at last. Under the 3D view you see which files that bed comes from.

**Quantity** is how often you print a bed. Set it to 3, and the bed and the tab **Total filament** count its grams three times. A project with only one bed has no tabs, so there the quantity is beside the heading **Filament**.

Click **Change** to use another spool. A filament has the same spools on every bed, so it changes on all beds that use it.

| Bed | How Filacrypt knows what it needs |
|---|---|
| **Not sliced yet** | From where each part stands in the 3MF. Bambu Studio and OrcaSlicer list what is on each plate |
| **Sliced** | From the sliced file, with the grams. The name says which bed it is, because PrusaSlicer ends it with that, such as `lamp_bed2.bgcode` |

Each bed has one sliced file. If you renamed it and the beds use the same filaments, Filacrypt asks which bed it is. It shows the picture from the sliced file beside one of the bed you choose, so you can compare them. It also asks when that bed has another sliced file already, which the new one replaces. You can also add it right on the card of its bed.

A sliced file is made for one printer, and another printer can take other amounts, for example for purging. So add the one for the printer you'll use.

Sometimes it can't be known which bed needs what, for example when a part stands beside the beds. Then those beds are shown together, and the page says so.

For a 3MF that was added before this tab existed, Filacrypt reads the stored copy when you open the tab, and saves what it found. Only if there is no stored copy, it asks you to add the file again.

Empty plates in Bambu Studio don't count: if plate 2 is empty, plate 3 is bed 2 here.

## Starter colors

PrusaSlicer fills in a color for every tool and filament. They stay that way until you change them, so a file can say "pink" for something you'll print in black.

A filament that still has such a color is labeled "Starter color", and no spool is suggested for it by color. Click the color to set the one you'll print, or save it as it is if it's right. You can also just choose a spool: that settles it too.

- For a printer with several tools, this is when **all** its tool colors are the ones PrusaSlicer starts with. If you changed one, you've been there, and the others are taken as chosen.
- This knows the starter colors of Prusa printers and of the common filament profiles.

## Which spools are suggested

1. **Close matches**: the same material, and a color that looks close. Nearest first.
2. **Same material**: the other spools of that material.
3. **Other materials**: everything else.

"Close" is measured the way eyes see color, not by comparing the color codes. For black, a jet black, a soft black and a glittery black are all close. Dark blue is not.

If the spool you choose isn't enough, the next one is suggested, until it adds up. A spool that you chose for two filaments is only counted once.

## The 3D view

A project shows its 3MF in 3D, and you can turn and zoom it. Each part has the color of the spool you chose for it. Until you choose one, it has the color from the file.

The project's files are on the tab beside it.

Each filament also has a small picture of just its parts. Click it (the cube in its corner says you can), and the large view shows those parts in color and the rest in see-through grey. For example, click the picture at "Red PLA" to see that it's the belt and the shoes. These pictures are drawn from the model, so each one has a spinner until the model is there. The pictures of beds work the same way, but there the large view leaves out the other beds and comes closer. What is shown has a thick copper border around its picture. Going back to **Total filament** shows all of the model again.

```mermaid
sequenceDiagram
    participant B as Your browser
    participant P as projects
    participant S as Model storage (S3)
    B->>P: May I store lamp.3mf, 58 MB?
    P->>B: Yes, with this form
    B->>S: The file
    B->>P: Done
    P->>S: Move it to its place
```

- **Only people in your workspace can open it.** The storage is private. Your browser gets a link that works for one file, for a few minutes.
- **It's downloaded once.** The browser keeps the last five models on your device, so the next visit is quicker. Signing out removes them.
- **There is a limit:** 200 MB for one file and 5 GB for a workspace. A file over it is still added, but without the 3D view.
- **Removing a file, a project or a workspace** deletes its models too.

## Example

A lamp needs 260 g of black PLA: 130 g for each of its two beds. You choose a black spool with 180 g left.

- One bed fits on it. The second doesn't, because 50 g is left.
- The row says "80 g short" and suggests your next black spool.
- With that one added, the row is ready, and it says which bed to print with which spool.

## Good to know

- **Choosing a spool changes nothing on the spool.** Its weight changes when you [print](How-it-fits-together.md) and the print is recorded.
- **A color change during a print** has no grams of its own. Files only give the total for that place in the slicer, so nothing is guessed.
- **Several beds in one 3MF** are sliced one by one, so each has its own sliced file. You are asked if a file belongs to the project; it's never assumed.
- **Everyone who may change filament** can change projects.

## Where in the code

- Reading files: [`features/projects/reading/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/projects/reading), with the starter colors in `starterColors.ts`
- The page: [`features/projects/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/projects)
- The 3D view: [`features/projects/model/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/projects/model), and the storage in [`model-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/model-service/index.ts) and [`models.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/infrastructure/models.yaml)
- The API: [`handlers/projects/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/handlers/projects), and the rules in [`project-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/project-service/index.ts)
