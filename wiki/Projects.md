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
| **3MF project** (`.3mf`) | Colors, materials, the parts printed with each, how many beds, and a picture |
| **Sliced file** (`.gcode`, `.bgcode`) | Colors, materials, a picture, and how many grams each filament takes |

A 3MF has no grams, because nothing is sliced yet. Without grams, a project only matches colors. Add the sliced files of the same project, and it also tells you if a spool is enough.

The file stays on your device. Only what was read from it is saved, with a small picture.

This works with files from PrusaSlicer.

## How filaments become rows

Files that need the same color and material share one row, and their grams are added up. A file you print twice counts twice. What is marked as printed doesn't count any more.

If a color or material is wrong, for example because the slicer had a default color, you can correct it. That changes it in every file of the project. When the corrected one is in the project already, the two rows become one.

## Which spools are suggested

1. **Close matches**: the same material, and a color that looks close. Nearest first.
2. **Same material**: the other spools of that material.
3. **Other materials**: everything else.

"Close" is measured the way eyes see color, not by comparing the color codes. For black, a jet black, a soft black and a glittery black are all close. Dark blue is not.

If the spool you choose isn't enough, the next one is suggested, until it adds up. A spool that you chose for two filaments is only counted once.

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

- Reading files: [`features/projects/reading/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/projects/reading)
- The page: [`features/projects/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/projects)
- The API: [`handlers/projects/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/handlers/projects), and the rules in [`project-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/project-service/index.ts)
