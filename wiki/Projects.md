# Projects

A project tells you which of your spools to use for a print, and if they have enough on them. You add the files from your slicer, and Filacrypt lists the colors and materials they need, with the closest spools you own.

![A project: the model in 3D, and the filament it needs](images/project.webp)

## Start a project

1. Go to **Projects** and choose **New project**. Give it a name.
2. Choose **Add files**, and pick the files from your slicer.
3. Choose a spool for each filament in the list.
4. Print it, and mark it as printed.

![The list of projects](images/projects.webp)

## Which files to add

| File | What you get |
|---|---|
| **The 3MF project** (`.3mf`) | The colors, the parts, the beds and the 3D view |
| **The sliced files** (`.gcode`, `.bgcode`) | How many grams each filament takes |

Add both for the best result. A 3MF has no grams, because nothing is sliced yet. Without them a project can only match colors, and a yellow message asks for the sliced files.

| Slicer | 3MF project | Sliced file |
|---|---|---|
| **PrusaSlicer** | Yes | Yes |
| **Bambu Studio, OrcaSlicer** | Yes | Not yet, so these projects only match colors |

With several beds, you slice them one by one, so each bed has its own sliced file. Add the one for the printer you'll use: another printer can take other amounts.

## Choose the spools

Each filament has a row: its color and material, the grams it needs, the parts it's for, and the spools you chose.

1. Choose **Choose a spool** in the row.
2. Pick one. The closest are on top.

![Choosing a spool for the white parts](images/choose-spools.webp)

| Group | What's in it |
|---|---|
| **Close matches** | The same material, in a color that looks close. The nearest is first |
| **Same material** | Your other spools of that material |
| **Other materials** | Everything else |

"Close" is about how it looks to you, not about color codes. For black, a jet black, a soft black and a glittery black are all close. Dark blue isn't.

Then the row says how it's going:

| Label | What it means |
|---|---|
| **Ready** | What you chose is enough |
| **80 g short** | It isn't. Add another spool, until it adds up |
| **Spool chosen** | You chose one, but there are no grams to check it with |
| **Starter color** | [Set the real color](#starter-color) first |
| **Printed** | You marked everything that uses it as printed |

Choosing a spool doesn't change it. Its weight goes down when you [log the print](Prints.md).

### Starter color

PrusaSlicer fills in a color for every tool and filament. Until you change one there, a file can say "pink" for something you'll print in black. Click the color to set the one you'll print, or save it as it is if it's right.

### A wrong color or material

Click the color circle to change it. That changes it in every file of the project.

## By bed

If your project has more than one bed, the tab **By bed** shows what to have in the printer for each of them. A project with ten colors may need only five at a time.

![The By bed tab, with bed 2 in the 3D view](images/project-by-bed.webp)

- **Click the picture of a bed** to see only that bed in the 3D view.
- **Quantity** is how often you'll print it. Set it to 3, and its grams count three times, also under **Total filament**.
- **Change** picks another spool. It changes on every bed that uses that filament.
- **Add sliced file** adds the grams of that bed.

PrusaSlicer puts the bed in a file's name, such as `lamp_bed2.gcode`. If you renamed it, Filacrypt may ask which bed it is, with a picture of both so you can compare:

![Two pictures side by side: the sliced file, and the bed you choose](images/which-bed.webp)

## The 3D view

- **Turn it** by dragging, and **zoom** with plus and minus, your mouse wheel or two fingers. **Reset view** goes back.
- **Each part has the color of the spool you chose.** Until you choose one, it has the color from the file.
- **Click the small picture in a row** to see only those parts in color. **Show everything** goes back.

## After printing

Open the **Files** tab. Choose **Mark printed** on a file or a bed. What's printed doesn't count any more, so you see what you still need. **Undo** takes it back. With several copies, mark them one at a time.

This is only for your planning. It doesn't take anything off a spool: [log the print](Prints.md) for that.

## Example

A lamp needs 260 g of black PLA: 130 g for each of its two beds. You choose a black spool with 180 g left.

- One bed fits on it. The second doesn't, because 50 g is left.
- The row says "80 g short" and suggests your next black spool.
- With that one added, the row is ready, and it says which bed to print with which spool.

## Good to know

- **Adding a file again** asks if it's a new version. The new one replaces the old one.
- **Files are never combined without asking.** If a sliced file looks like it belongs to a 3MF, you're asked.
- **Your 3MF is stored,** so you can look at it on another device. Only people in your workspace can open it. Sliced files are never uploaded.
- **A color change during a print** has no grams of its own, because files only give the total.
- **Empty plates in Bambu Studio don't count.** If plate 2 is empty, plate 3 is bed 2 here.
- **Everyone with the Update permission** can change projects.

How files are read and stored is in [How projects work](How-projects-work.md).
