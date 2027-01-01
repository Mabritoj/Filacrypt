# How projects work

The browser reads the files, and the API only saves what was found in them. What a project needs, which spools are close and what to print with which spool is worked out in the browser too, each time the page is shown.

What you see and do on these pages is in the manual, under [Projects](Projects.md).

```mermaid
flowchart LR
    F["3MF or sliced file"] -->|"reading/"| P["Colors, parts, grams, beds"]
    P -->|saved by the API| D[("DynamoDB")]
    D --> N["needs.ts<br/>what it needs"]
    S["Your spools"] --> A["allocate.ts<br/>which print gets which spool"]
    N --> A
    A --> G["suggest.ts<br/>what to offer"]
    F -->|3MF only| M["model/<br/>the 3D view"]
```

## What is read from a file

| File | Where it's found |
|---|---|
| **PrusaSlicer 3MF** | The settings in `Metadata/Slic3r_PE.config`, the parts in `Slic3r_PE_model.config`, color changes by height, and the beds |
| **Bambu Studio or OrcaSlicer 3MF** | `Metadata/project_settings.config` and `model_settings.config`. The shapes can be in files of their own |
| **Any other 3MF** | The colors in the model itself: one filament for each |
| **`.gcode`** | The pictures at the start and the settings at the end. Only 2 MB of each end is read |
| **`.bgcode`** | The blocks before the G-code: pictures, settings and amounts |

The model inside a 3MF can be hundreds of megabytes. It's read as a stream, so it's never in memory as a whole, and the page stays usable.

### Which bed a part is on

- **PrusaSlicer** lays its beds out in a square that grows, and only saves where each part stands on the whole of that. So the bed is worked out from the position and the size of the bed.
- **Bambu Studio and OrcaSlicer** list what's on each plate.
- **If a part stands beside the beds,** it can't be said which bed needs what. Then the page shows those beds together.

### Starter colors

PrusaSlicer gives each tool and filament a color until someone changes it. A filament that still has one isn't matched by color. For a printer with several tools, that's when **all** its tools have the colors PrusaSlicer starts with: if one was changed, someone has looked at them.

## From files to rows

1. **`needs.ts`** puts filaments with the same color and material together, and adds up their grams. A bed counts as often as its quantity, and not at all once it's printed.
2. **`allocate.ts`** divides the prints over the spools that were chosen. Whole prints come first. Only a print that no single spool has enough for is divided, with a change of spool partway. A spool chosen for two filaments is only counted once.
3. **`suggest.ts`** ranks the other spools. Color is compared in a way that follows the eye (the OKLab color space), in [`color.ts`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/website/src/utils/color.ts).
4. **`planBeds.ts`** does the same for each bed.

These are plain functions without any page around them, so a rule changes in one place and has its own tests.

## Storing a model

Only 3MF files are stored, for the 3D view. They go straight to S3, because API Gateway takes at most 10 MB.

```mermaid
sequenceDiagram
    participant B as Browser
    participant P as projects
    participant S as S3
    B->>P: POST model: 58 MB
    P->>B: A form that is good for one upload
    B->>S: The file, to pending/
    B->>P: PUT model: done
    P->>S: Check its size, and move it to its place
    P->>P: Count it for the workspace
```

- **The bucket is private.** To look at a model, the browser asks for a link to that one file, which works for a few minutes.
- **The limits** are 200 MB for a file and 5 GB for a workspace. The form itself refuses a larger file.
- **An upload that is never finished** stays in `pending/`, and S3 deletes it after a day.
- **The browser keeps the last five models** on the device. Signing out removes them.
- **Deleting a workspace** starts `model-cleanup`, which deletes its models. That can take longer than a request may.

## The 3D view

It's drawn with WebGL 2, without a 3D library.

1. **`readShapes.ts`** turns the 3MF into triangles, sorted by filament. Painted parts are cut up by color. It gives up on a model with too much detail, instead of freezing the page.
2. **`drawShapes.ts`** draws them. The color of each filament is the only thing that changes when you choose a spool.
3. **`ModelView.tsx`** handles turning and zooming.

The small pictures in the rows and on the beds come from the same drawing, so a model is only loaded once.

## Two people at once

A project counts every change to it or its files in `version`. A change is only saved if nobody else's came first. Otherwise it's done again on top of theirs, and if that keeps failing, the answer is `409 PROJECT_CHANGED`.

## Where in the code

- Reading files: [`features/projects/reading/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/projects/reading), with the starter colors in `starterColors.ts`
- The rules and the pages: [`features/projects/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/projects)
- The 3D view: [`features/projects/model/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/website/src/features/projects/model)
- The API: [`handlers/projects/`](https://github.com/Mabritoj/Filacrypt/tree/main/webapp/handlers/projects), with the rules in [`project-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/project-service/index.ts)
- The storage: [`model-service`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/layers/common/src/domain/model-service/index.ts) and [`models.yaml`](https://github.com/Mabritoj/Filacrypt/blob/main/webapp/infrastructure/models.yaml)
